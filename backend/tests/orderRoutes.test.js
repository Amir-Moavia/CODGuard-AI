import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { env } from '../src/config/env.js';
import { User } from '../src/models/User.js';
import { Customer } from '../src/models/Customer.js';
import { Order } from '../src/models/Order.js';
import { Store } from '../src/models/Store.js';
import { findDuplicateOrder } from '../src/services/duplicateDetector.js';
import { detectOrderVelocity } from '../src/services/velocityDetector.js';

vi.mock('../src/services/duplicateDetector.js', () => ({
  DEFAULT_DUPLICATE_WINDOW_HOURS: 24,
  findDuplicateOrder: vi.fn(),
}));

vi.mock('../src/services/velocityDetector.js', () => ({
  detectOrderVelocity: vi.fn(),
}));

function createStoreQuery(result) {
  const query = {
    select: vi.fn(() => query),
    session: vi.fn(() => query),
    lean: vi.fn().mockResolvedValue(result),
  };
  return query;
}

describe('POST /api/orders', () => {
  const firstUserId = new mongoose.Types.ObjectId();
  const firstStoreId = new mongoose.Types.ObjectId();
  const secondUserId = new mongoose.Types.ObjectId();
  const secondStoreId = new mongoose.Types.ObjectId();
  const customerId = new mongoose.Types.ObjectId();
  const validOrderData = {
    externalOrderId: 'PK-1042',
    customerName: 'Hamza Tariq',
    phone: '03001234567',
    shippingAddress: 'House 14, Street 6, DHA Phase 5, Lahore',
    items: [{ name: 'Leather Jacket', quantity: 1, pricePKR: 18500 }],
    totalAmountPKR: 18500,
  };
  const originalNodeEnv = env.NODE_ENV;
  const originalSyntheticPhoneFlag = env.ALLOW_SYNTHETIC_TEST_PHONE;
  let session;

  beforeEach(() => {
    vi.restoreAllMocks();
    env.NODE_ENV = 'test';
    env.ALLOW_SYNTHETIC_TEST_PHONE = 'false';
    session = {
      withTransaction: vi.fn(async (callback) => callback()),
      endSession: vi.fn().mockResolvedValue(undefined),
    };
    vi.spyOn(mongoose, 'startSession').mockResolvedValue(session);
    vi.spyOn(Store, 'findById').mockReturnValue(
      createStoreQuery({
        settings: {
          highValueThresholdPKR: 15000,
          duplicateWindowHours: 24,
        },
      })
    );
    vi.spyOn(Customer, 'findOneAndUpdate').mockResolvedValue({ _id: customerId });
    vi.spyOn(Order, 'create').mockImplementation(async ([order]) => [
      { _id: new mongoose.Types.ObjectId(), ...order },
    ]);
    findDuplicateOrder.mockReset().mockResolvedValue({
      isDuplicate: false,
      duplicateOfOrderId: null,
      matchType: null,
    });
    detectOrderVelocity.mockReset().mockResolvedValue({
      ordersIncludingCandidate: 1,
      isVelocitySpike: false,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    env.NODE_ENV = originalNodeEnv;
    env.ALLOW_SYNTHETIC_TEST_PHONE = originalSyntheticPhoneFlag;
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

  it('rejects unauthenticated requests', async () => {
    const response = await request(app).post('/api/orders').send(validOrderData);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
    expect(mongoose.startSession).not.toHaveBeenCalled();
  });

  it('creates an order using the authenticated store and returns 201', async () => {
    authorizeUsers();

    const response = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`)
      .send(validOrderData);

    expect(response.status).toBe(201);
    expect(response.body.order).toMatchObject({
      storeId: firstStoreId.toString(),
      customerId: customerId.toString(),
      externalOrderId: 'PK-1042',
      phoneNormalized: '+923001234567',
      verificationStatus: 'PENDING_VERIFICATION',
      riskAssessment: {
        score: 20,
        level: 'LOW',
        reasons: [
          {
            code: 'HIGH_VALUE_COD',
            message: 'COD amount meets or exceeds the store high-value threshold.',
            points: 20,
          },
        ],
        isDuplicate: false,
        duplicateOfOrderId: null,
      },
    });
    expect(Customer.findOneAndUpdate).toHaveBeenCalledWith(
      { storeId: firstStoreId, phoneNormalized: '+923001234567' },
      expect.any(Object),
      expect.objectContaining({ session })
    );
    expect(Order.create.mock.calls[0][0][0].storeId).toBe(firstStoreId);
  });

  it('rejects the synthetic phone token unless explicitly enabled in development', async () => {
    authorizeUsers();

    const response = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`)
      .send({ ...validOrderData, phone: 'CODGUARD_DEV_TEST_PHONE' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_PHONE_NUMBER');
    expect(mongoose.startSession).not.toHaveBeenCalled();
  });

  it('creates one pending order with a unique synthetic customer identity in enabled development', async () => {
    authorizeUsers();
    env.NODE_ENV = 'development';
    env.ALLOW_SYNTHETIC_TEST_PHONE = 'true';
    const syntheticOrderData = {
      ...validOrderData,
      externalOrderId: 'CODGUARD-GEMINI-TEST-01',
      customerName: 'CODGuard Gemini Test',
      phone: 'CODGUARD_DEV_TEST_PHONE',
      shippingAddress: 'Synthetic test address',
      items: [{ name: 'Gemini Test Item', quantity: 1, pricePKR: 1000 }],
      totalAmountPKR: 1000,
    };

    const firstResponse = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`)
      .send(syntheticOrderData);
    const secondResponse = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`)
      .send({ ...syntheticOrderData, externalOrderId: 'CODGUARD-GEMINI-TEST-02' });

    expect(firstResponse.status).toBe(201);
    expect(secondResponse.status).toBe(201);
    const firstOrder = firstResponse.body.order;
    const secondOrder = secondResponse.body.order;
    expect(firstOrder).toMatchObject({
      storeId: firstStoreId.toString(),
      externalOrderId: 'CODGUARD-GEMINI-TEST-01',
      phoneRaw: 'CODGUARD_DEV_TEST_PHONE',
      verificationStatus: 'PENDING_VERIFICATION',
    });
    expect(firstOrder.phoneNormalized).toMatch(/^DEVTEST:[0-9a-f-]{36}$/);
    expect(secondOrder.phoneNormalized).toMatch(/^DEVTEST:[0-9a-f-]{36}$/);
    expect(secondOrder.phoneNormalized).not.toBe(firstOrder.phoneNormalized);
    expect(firstOrder.phoneNormalized).not.toMatch(/^\+92/);
    expect(findDuplicateOrder).not.toHaveBeenCalled();
    expect(detectOrderVelocity).not.toHaveBeenCalled();
    expect(Customer.findOneAndUpdate.mock.calls.map(([filter]) => filter.phoneNormalized)).toEqual([
      firstOrder.phoneNormalized,
      secondOrder.phoneNormalized,
    ]);
  });

  it('isolates order creation to each authenticated merchant store', async () => {
    authorizeUsers();
    const firstResponse = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`)
      .send(validOrderData);
    const secondResponse = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenFor(secondUserId)}`)
      .send({ ...validOrderData, externalOrderId: 'PK-2042' });

    expect(firstResponse.status).toBe(201);
    expect(secondResponse.status).toBe(201);
    expect(Customer.findOneAndUpdate.mock.calls.map(([filter]) => filter.storeId)).toEqual([
      firstStoreId,
      secondStoreId,
    ]);
    expect(Order.create.mock.calls.map(([orders]) => orders[0].storeId)).toEqual([
      firstStoreId,
      secondStoreId,
    ]);
  });

  it('rejects client attempts to override storeId', async () => {
    authorizeUsers();

    const response = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`)
      .send({ ...validOrderData, storeId: secondStoreId.toString() });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(mongoose.startSession).not.toHaveBeenCalled();
  });

  it('rejects client attempts to supply a risk assessment', async () => {
    authorizeUsers();

    const response = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`)
      .send({
        ...validOrderData,
        riskAssessment: { score: 100, level: 'HIGH', isDuplicate: true },
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(mongoose.startSession).not.toHaveBeenCalled();
  });

  it.each([
    ['missing external order ID', { ...validOrderData, externalOrderId: '' }],
    ['missing items', { ...validOrderData, items: undefined }],
    ['invalid item quantity', { ...validOrderData, items: [{ name: 'Jacket', quantity: 0, pricePKR: 1 }] }],
    ['empty shipping address', { ...validOrderData, shippingAddress: '   ' }],
  ])('rejects %s', async (_label, body) => {
    authorizeUsers();

    const response = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`)
      .send(body);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(mongoose.startSession).not.toHaveBeenCalled();
  });

  it('rejects invalid Pakistani phone numbers', async () => {
    authorizeUsers();

    const response = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`)
      .send({ ...validOrderData, phone: '+12025550123' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_PHONE_NUMBER');
    expect(mongoose.startSession).not.toHaveBeenCalled();
  });

  it('accepts and records an incomplete but non-empty address', async () => {
    authorizeUsers();

    const response = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`)
      .send({ ...validOrderData, shippingAddress: 'Karachi' });

    expect(response.status).toBe(201);
    expect(response.body.order.shippingAddress).toMatchObject({
      raw: 'Karachi',
      isComplete: false,
      missingFields: ['raw'],
    });
  });

  it('returns 500 through the centralized handler on database errors', async () => {
    authorizeUsers();
    vi.spyOn(Customer, 'findOneAndUpdate').mockRejectedValue(new Error('database unavailable'));

    const response = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`)
      .send(validOrderData);

    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe('INTERNAL_ERROR');
    expect(session.endSession).toHaveBeenCalledOnce();
  });
});
