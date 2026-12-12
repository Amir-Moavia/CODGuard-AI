import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { env } from '../src/config/env.js';
import { User } from '../src/models/User.js';
import { processCustomerMessage } from '../src/services/orderWorkflow.js';

vi.mock('../src/services/orderWorkflow.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    processCustomerMessage: vi.fn(),
  };
});

describe('POST /api/orders/:orderId/conversation', () => {
  const userId = new mongoose.Types.ObjectId();
  const storeId = new mongoose.Types.ObjectId();
  const orderId = new mongoose.Types.ObjectId();

  beforeEach(() => {
    vi.restoreAllMocks();
    processCustomerMessage.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function authorizeUser(store = storeId) {
    vi.spyOn(User, 'findById').mockReturnValue({
      select: vi.fn().mockResolvedValue({ _id: userId, storeId: store }),
    });
  }

  function token() {
    return jwt.sign({ sub: userId.toString() }, env.JWT_SECRET, { expiresIn: '1h' });
  }

  it('requires authentication', async () => {
    const response = await request(app)
      .post(`/api/orders/${orderId}/conversation`)
      .send({ message: 'Please confirm my order' });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
    expect(processCustomerMessage).not.toHaveBeenCalled();
  });

  it('passes only authenticated store scope and validated input to the workflow', async () => {
    authorizeUser();
    const result = {
      orderId: orderId.toString(),
      intent: 'CONFIRM',
      response: 'Your order has been confirmed.',
      orderStatus: 'CONFIRMED',
      citations: [],
    };
    processCustomerMessage.mockResolvedValue(result);

    const response = await request(app)
      .post(`/api/orders/${orderId}/conversation`)
      .set('Authorization', `Bearer ${token()}`)
      .send({ message: 'Yes, please confirm' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual(result);
    expect(processCustomerMessage).toHaveBeenCalledWith({
      storeId,
      orderId: orderId.toString(),
      message: 'Yes, please confirm',
    });
  });

  it.each([
    ['empty message', { message: '  ' }],
    ['oversized message', { message: 'x'.repeat(2001) }],
    ['client store override', { message: 'yes', storeId: new mongoose.Types.ObjectId().toString() }],
    ['customer override', { message: 'yes', customerId: new mongoose.Types.ObjectId().toString() }],
  ])('rejects %s', async (_label, body) => {
    authorizeUser();

    const response = await request(app)
      .post(`/api/orders/${orderId}/conversation`)
      .set('Authorization', `Bearer ${token()}`)
      .send(body);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(processCustomerMessage).not.toHaveBeenCalled();
  });

  it('rejects invalid order IDs before invoking the workflow', async () => {
    authorizeUser();

    const response = await request(app)
      .post('/api/orders/not-an-id/conversation')
      .set('Authorization', `Bearer ${token()}`)
      .send({ message: 'Hello' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(processCustomerMessage).not.toHaveBeenCalled();
  });

  it('uses the same safe not-found response for orders outside the authenticated store', async () => {
    authorizeUser();
    processCustomerMessage.mockRejectedValue(
      Object.assign(new Error('Order not found'), {
        statusCode: 404,
        code: 'ORDER_NOT_FOUND',
        isOperational: true,
      })
    );

    const response = await request(app)
      .post(`/api/orders/${orderId}/conversation`)
      .set('Authorization', `Bearer ${token()}`)
      .send({ message: 'Hello' });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('ORDER_NOT_FOUND');
    expect(response.body.error.message).toBe('Order not found');
  });

  it('sanitizes unexpected internal failures', async () => {
    authorizeUser();
    processCustomerMessage.mockRejectedValue(new Error('test-api-key mongodb://internal/database'));

    const response = await request(app)
      .post(`/api/orders/${orderId}/conversation`)
      .set('Authorization', `Bearer ${token()}`)
      .send({ message: 'Hello' });

    expect(response.status).toBe(500);
    expect(response.body.error).toEqual({
      code: 'CONVERSATION_PROCESSING_FAILED',
      message: 'Conversation processing failed',
    });
    expect(JSON.stringify(response.body)).not.toContain('test-api-key');
    expect(JSON.stringify(response.body)).not.toContain('mongodb://internal');
  });
});
