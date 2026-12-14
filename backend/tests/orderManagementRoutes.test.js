import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { env } from '../src/config/env.js';
import { User } from '../src/models/User.js';
import {
  getOrderById,
  listOrders,
  updateOrderStatus,
} from '../src/services/orderService.js';

vi.mock('../src/services/orderService.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    getOrderById: vi.fn(),
    listOrders: vi.fn(),
    updateOrderStatus: vi.fn(),
  };
});

describe('authenticated order management routes', () => {
  const firstUserId = new mongoose.Types.ObjectId();
  const firstStoreId = new mongoose.Types.ObjectId();
  const secondUserId = new mongoose.Types.ObjectId();
  const secondStoreId = new mongoose.Types.ObjectId();
  const orderId = new mongoose.Types.ObjectId();

  beforeEach(() => {
    vi.restoreAllMocks();
    getOrderById.mockReset();
    listOrders.mockReset();
    updateOrderStatus.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function authorizeUsers() {
    const users = new Map([
      [firstUserId.toString(), { _id: firstUserId, storeId: firstStoreId }],
      [secondUserId.toString(), { _id: secondUserId, storeId: secondStoreId }],
    ]);
    vi.spyOn(User, 'findById').mockImplementation((userId) => ({
      select: vi.fn().mockResolvedValue(users.get(userId.toString())),
    }));
  }

  function tokenFor(userId) {
    return jwt.sign({ sub: userId.toString() }, env.JWT_SECRET, { expiresIn: '1h' });
  }

  it.each([
    ['GET', '/api/orders'],
    ['GET', `/api/orders/${orderId}`],
    ['PATCH', `/api/orders/${orderId}/status`],
  ])('requires authentication for %s %s', async (method, path) => {
    const response =
      method === 'PATCH'
        ? await request(app).patch(path).send({ status: 'CONFIRMED' })
        : await request(app).get(path);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
    expect(listOrders).not.toHaveBeenCalled();
    expect(getOrderById).not.toHaveBeenCalled();
    expect(updateOrderStatus).not.toHaveBeenCalled();
  });

  it('lists authenticated-store orders with filters and pagination metadata', async () => {
    authorizeUsers();
    const result = {
      orders: [{ _id: orderId, storeId: firstStoreId, verificationStatus: 'CONFIRMED' }],
      pagination: {
        page: 2,
        limit: 10,
        total: 11,
        totalPages: 2,
        hasNextPage: false,
        hasPreviousPage: true,
      },
    };
    listOrders.mockResolvedValue(result);

    const response = await request(app)
      .get('/api/orders')
      .query({
        status: 'CONFIRMED',
        riskLevel: 'HIGH',
        search: ' Hamza ',
        page: '2',
        limit: '10',
      })
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual(JSON.parse(JSON.stringify(result)));
    expect(listOrders).toHaveBeenCalledWith({
      storeId: firstStoreId,
      status: 'CONFIRMED',
      riskLevel: 'HIGH',
      search: 'Hamza',
      page: 2,
      limit: 10,
    });
  });

  it('passes each merchant store scope to the list service', async () => {
    authorizeUsers();
    listOrders.mockResolvedValue({
      orders: [],
      pagination: {
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 0,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });

    await request(app)
      .get('/api/orders')
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`);
    await request(app)
      .get('/api/orders')
      .set('Authorization', `Bearer ${tokenFor(secondUserId)}`);

    expect(listOrders.mock.calls.map(([options]) => options.storeId)).toEqual([
      firstStoreId,
      secondStoreId,
    ]);
  });

  it.each([
    ['invalid status', { status: 'PROCESSING' }],
    ['invalid risk level', { riskLevel: 'CRITICAL' }],
    ['invalid page', { page: '0' }],
    ['limit above maximum', { limit: '101' }],
    ['unknown store override', { storeId: new mongoose.Types.ObjectId().toString() }],
  ])('rejects %s filters', async (_label, query) => {
    authorizeUsers();

    const response = await request(app)
      .get('/api/orders')
      .query(query)
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(listOrders).not.toHaveBeenCalled();
  });

  it('returns an order detail with the authenticated store scope', async () => {
    authorizeUsers();
    const order = {
      _id: orderId,
      storeId: firstStoreId,
      customerId: { name: 'Hamza Tariq' },
      auditLog: [{ action: 'ORDER_CREATED' }],
    };
    getOrderById.mockResolvedValue(order);

    const response = await request(app)
      .get(`/api/orders/${orderId}`)
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`);

    expect(response.status).toBe(200);
    expect(response.body.order).toMatchObject({
      _id: orderId.toString(),
      customerId: { name: 'Hamza Tariq' },
      auditLog: [{ action: 'ORDER_CREATED' }],
    });
    expect(getOrderById).toHaveBeenCalledWith({
      storeId: firstStoreId,
      orderId: orderId.toString(),
    });
  });

  it('rejects invalid order IDs before service lookup', async () => {
    authorizeUsers();

    const response = await request(app)
      .get('/api/orders/not-an-id')
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(getOrderById).not.toHaveBeenCalled();
  });

  it('returns the same 404 for an order unavailable to the authenticated store', async () => {
    authorizeUsers();
    getOrderById.mockRejectedValue(
      Object.assign(new Error('Order not found'), {
        statusCode: 404,
        code: 'ORDER_NOT_FOUND',
        isOperational: true,
      })
    );

    const response = await request(app)
      .get(`/api/orders/${orderId}`)
      .set('Authorization', `Bearer ${tokenFor(secondUserId)}`);

    expect(response.status).toBe(404);
    expect(response.body.error).toEqual({
      code: 'ORDER_NOT_FOUND',
      message: 'Order not found',
    });
    expect(getOrderById).toHaveBeenCalledWith({
      storeId: secondStoreId,
      orderId: orderId.toString(),
    });
  });

  it('passes database failures to the centralized error handler', async () => {
    authorizeUsers();
    getOrderById.mockRejectedValue(new Error('database connection failure'));

    const response = await request(app)
      .get(`/api/orders/${orderId}`)
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`);

    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe('INTERNAL_ERROR');
  });

  it('updates order status and attributes the audit actor to the authenticated user', async () => {
    authorizeUsers();
    const order = { _id: orderId, verificationStatus: 'CONFIRMED' };
    updateOrderStatus.mockResolvedValue(order);

    const response = await request(app)
      .patch(`/api/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`)
      .send({ status: 'CONFIRMED' });

    expect(response.status).toBe(200);
    expect(response.body.order).toMatchObject({
      _id: orderId.toString(),
      verificationStatus: 'CONFIRMED',
    });
    expect(updateOrderStatus).toHaveBeenCalledWith({
      storeId: firstStoreId,
      orderId: orderId.toString(),
      status: 'CONFIRMED',
      actor: firstUserId.toString(),
    });
  });

  it('allows demo accounts to update orders in their isolated demo store', async () => {
    vi.spyOn(User, 'findById').mockImplementation((userId) => ({
      select: vi.fn().mockResolvedValue({
        _id: userId,
        isDemo: true,
        storeId: firstStoreId,
      }),
    }));
    const order = { _id: orderId, verificationStatus: 'CONFIRMED' };
    updateOrderStatus.mockResolvedValue(order);

    const response = await request(app)
      .patch(`/api/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`)
      .send({ status: 'CONFIRMED' });

    expect(response.status).toBe(200);
    expect(updateOrderStatus).toHaveBeenCalledWith({
      storeId: firstStoreId,
      orderId: orderId.toString(),
      status: 'CONFIRMED',
      actor: firstUserId.toString(),
    });
  });

  it('rejects invalid status and order ID values', async () => {
    authorizeUsers();

    const invalidStatusResponse = await request(app)
      .patch(`/api/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`)
      .send({ status: 'PROCESSING' });
    const invalidIdResponse = await request(app)
      .patch('/api/orders/not-an-id/status')
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`)
      .send({ status: 'CANCELLED' });

    expect(invalidStatusResponse.status).toBe(400);
    expect(invalidIdResponse.status).toBe(400);
    expect(updateOrderStatus).not.toHaveBeenCalled();
  });

  it.each(['storeId', 'customerId', 'rtoCount'])(
    'rejects a client-supplied %s status-update override',
    async (field) => {
      authorizeUsers();
      const body = { status: 'RTO', [field]: new mongoose.Types.ObjectId().toString() };

      const response = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${tokenFor(firstUserId)}`)
        .send(body);

      expect(response.status).toBe(400);
      expect(updateOrderStatus).not.toHaveBeenCalled();
    }
  );

  it('returns not found for status updates on orders outside the current store', async () => {
    authorizeUsers();
    updateOrderStatus.mockRejectedValue(
      Object.assign(new Error('Order not found'), {
        statusCode: 404,
        code: 'ORDER_NOT_FOUND',
        isOperational: true,
      })
    );

    const response = await request(app)
      .patch(`/api/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${tokenFor(secondUserId)}`)
      .send({ status: 'CANCELLED' });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('ORDER_NOT_FOUND');
    expect(updateOrderStatus).toHaveBeenCalledWith({
      storeId: secondStoreId,
      orderId: orderId.toString(),
      status: 'CANCELLED',
      actor: secondUserId.toString(),
    });
  });
});
