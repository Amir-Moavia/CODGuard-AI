import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { env } from '../src/config/env.js';
import { User } from '../src/models/User.js';
import { seedDemoOrders } from '../src/services/orderService.js';

vi.mock('../src/services/orderService.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    seedDemoOrders: vi.fn(),
  };
});

describe('POST /api/orders/seed-demo', () => {
  const firstUserId = new mongoose.Types.ObjectId();
  const firstStoreId = new mongoose.Types.ObjectId();
  const secondUserId = new mongoose.Types.ObjectId();
  const secondStoreId = new mongoose.Types.ObjectId();

  beforeEach(() => {
    vi.restoreAllMocks();
    seedDemoOrders.mockReset();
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

  it('requires authentication', async () => {
    const response = await request(app).post('/api/orders/seed-demo');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
    expect(seedDemoOrders).not.toHaveBeenCalled();
  });

  it('creates demo orders for the authenticated store and returns a sanitized summary', async () => {
    authorizeUsers();
    seedDemoOrders.mockResolvedValue({
      requestedCount: 3,
      createdCount: 3,
      alreadyPresentCount: 0,
      skippedCount: 0,
      orders: [{ id: '675a', externalOrderId: 'CODGUARD-DEMO-001', status: 'PENDING_VERIFICATION' }],
    });

    const response = await request(app)
      .post('/api/orders/seed-demo')
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`);

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      requestedCount: 3,
      createdCount: 3,
      alreadyPresentCount: 0,
      skippedCount: 0,
      orders: [{ id: '675a', externalOrderId: 'CODGUARD-DEMO-001', status: 'PENDING_VERIFICATION' }],
    });
    expect(JSON.stringify(response.body)).not.toContain('phone');
    expect(seedDemoOrders).toHaveBeenCalledWith({ storeId: firstStoreId });
  });

  it('uses each authenticated merchant store independently', async () => {
    authorizeUsers();
    seedDemoOrders.mockResolvedValue({
      requestedCount: 3,
      createdCount: 0,
      alreadyPresentCount: 3,
      skippedCount: 0,
      orders: [],
    });

    await request(app)
      .post('/api/orders/seed-demo')
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`);
    await request(app)
      .post('/api/orders/seed-demo')
      .set('Authorization', `Bearer ${tokenFor(secondUserId)}`);

    expect(seedDemoOrders.mock.calls.map(([options]) => options.storeId)).toEqual([
      firstStoreId,
      secondStoreId,
    ]);
  });

  it('rejects a client-supplied storeId', async () => {
    authorizeUsers();

    const response = await request(app)
      .post('/api/orders/seed-demo')
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`)
      .send({ storeId: secondStoreId.toString() });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(seedDemoOrders).not.toHaveBeenCalled();
  });

  it('returns 200 when no new demo orders are needed', async () => {
    authorizeUsers();
    seedDemoOrders.mockResolvedValue({
      requestedCount: 3,
      createdCount: 0,
      alreadyPresentCount: 3,
      skippedCount: 0,
      orders: [],
    });

    const response = await request(app)
      .post('/api/orders/seed-demo')
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`)
      .send({});

    expect(response.status).toBe(200);
    expect(response.body.createdCount).toBe(0);
  });

  it('passes database failures to the centralized error handler', async () => {
    authorizeUsers();
    seedDemoOrders.mockRejectedValue(new Error('database connection failure'));

    const response = await request(app)
      .post('/api/orders/seed-demo')
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`);

    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe('INTERNAL_ERROR');
  });
});
