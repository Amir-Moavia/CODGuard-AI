import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import { Customer } from '../src/models/Customer.js';
import { Order } from '../src/models/Order.js';
import { Store } from '../src/models/Store.js';
import { env } from '../src/config/env.js';
import { seedDemoOrders } from '../src/services/orderService.js';

vi.mock('../src/services/duplicateDetector.js', () => ({
  DEFAULT_DUPLICATE_WINDOW_HOURS: 24,
  findDuplicateOrder: vi.fn(),
}));

vi.mock('../src/services/velocityDetector.js', () => ({
  detectOrderVelocity: vi.fn(),
}));

import { findDuplicateOrder } from '../src/services/duplicateDetector.js';
import { detectOrderVelocity } from '../src/services/velocityDetector.js';

describe('seedDemoOrders service', () => {
  const storeId = new mongoose.Types.ObjectId();
  const customerId = new mongoose.Types.ObjectId();
  const seededOrders = [];
  const originalEnv = {
    DEMO_MODE: env.DEMO_MODE,
    MONGO_URI: env.MONGO_URI,
    NODE_ENV: env.NODE_ENV,
  };
  let session;

  function queryResult(value) {
    return {
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue(value),
    };
  }

  function storeQuery(value) {
    return {
      select: vi.fn().mockReturnThis(),
      session: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue(value),
    };
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    env.DEMO_MODE = 'true';
    env.MONGO_URI = 'mongodb://127.0.0.1:27017/codguard_demo?directConnection=true';
    env.NODE_ENV = 'test';
    seededOrders.length = 0;
    session = {
      withTransaction: vi.fn(async (callback) => callback()),
      endSession: vi.fn().mockResolvedValue(undefined),
    };
    vi.spyOn(mongoose, 'startSession').mockResolvedValue(session);
    vi.spyOn(Store, 'findById').mockReturnValue(
      storeQuery({ isDemo: true, settings: { highValueThresholdPKR: 15000, duplicateWindowHours: 24 } })
    );
    vi.spyOn(Order, 'find').mockImplementation((filter) =>
      queryResult(
        seededOrders.filter(
          (order) =>
            order.storeId.toString() === filter.storeId.toString() &&
            filter.externalOrderId.$in.includes(order.externalOrderId)
        )
      )
    );
    vi.spyOn(Customer, 'find').mockImplementation(() => queryResult([]));
    vi.spyOn(Customer, 'findOneAndUpdate').mockResolvedValue({ _id: customerId });
    vi.spyOn(Order, 'updateOne').mockResolvedValue({ acknowledged: true, modifiedCount: 1 });
    vi.spyOn(Order, 'create').mockImplementation(async ([order]) => {
      const created = { _id: new mongoose.Types.ObjectId(), ...order };
      seededOrders.push(created);
      return [created];
    });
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
    Object.assign(env, originalEnv);
  });

  it('creates store-scoped, valid demo orders with customers and audit entries', async () => {
    const result = await seedDemoOrders({ storeId });

    expect(result).toMatchObject({
      requestedCount: 12,
      createdCount: 12,
      alreadyPresentCount: 0,
      skippedCount: 0,
    });
    expect(result.orders).toHaveLength(12);
    expect(Order.create).toHaveBeenCalledTimes(12);

    for (const [index, [orders, options]] of Order.create.mock.calls.entries()) {
      const order = orders[0];
      expect(options).toEqual({ session });
      expect(order).toMatchObject({
        storeId,
        customerId,
        externalOrderId: `CODGUARD-DEMO-${String(index + 1).padStart(3, '0')}`,
        phoneNormalized: expect.stringMatching(/^\+923\d{9}$/),
        verificationStatus: expect.stringMatching(/^[A-Z_]+$/),
        riskAssessment: expect.objectContaining({
          level: expect.stringMatching(/^(LOW|MEDIUM|HIGH)$/),
          isDuplicate: false,
        }),
        auditLog: expect.arrayContaining([
          expect.objectContaining({
            action: 'DEMO_ORDER_SEEDED',
            actor: 'SYSTEM',
          }),
        ]),
      });
      expect(order.shippingAddress.raw.trim().length).toBeGreaterThanOrEqual(1);
      expect(order.customerId).toBe(customerId);
    }

    expect(Customer.findOneAndUpdate).toHaveBeenCalledTimes(12);
    expect(Customer.findOneAndUpdate.mock.calls[0][1]).toMatchObject({
      $setOnInsert: {
        storeId,
        phoneNormalized: '+923000000001',
        name: 'Demo Customer 01',
      },
    });
    expect(Customer.findOneAndUpdate.mock.calls[0][1]).not.toHaveProperty('$set');
  });

  it('seeds a repeated-order example and a high-risk RTO-history case without counting the current RTO as history', async () => {
    const rtoCountByPhone = new Map();
    const customerIdsByPhone = new Map();
    const velocityCountByPhone = new Map();
    Customer.findOneAndUpdate.mockImplementation(async (filter, update) => {
      const { phoneNormalized } = filter;
      if (update.$set?.rtoCount !== undefined) {
        rtoCountByPhone.set(phoneNormalized, update.$set.rtoCount);
      }
      if (!customerIdsByPhone.has(phoneNormalized)) {
        customerIdsByPhone.set(phoneNormalized, new mongoose.Types.ObjectId());
      }
      return {
        _id: customerIdsByPhone.get(phoneNormalized),
        rtoCount: rtoCountByPhone.get(phoneNormalized) ?? 0,
      };
    });
    detectOrderVelocity.mockImplementation(async ({ phoneNormalized }) => {
      const count = (velocityCountByPhone.get(phoneNormalized) ?? 0) + 1;
      velocityCountByPhone.set(phoneNormalized, count);
      return {
        ordersIncludingCandidate: Math.min(count, 3),
        isVelocitySpike: count >= 3,
      };
    });

    await seedDemoOrders({ storeId });

    const orders = new Map(
      Order.create.mock.calls.map(([records]) => [records[0].externalOrderId, records[0]])
    );
    expect(orders.get('CODGUARD-DEMO-011').riskAssessment.reasons).toContainEqual(
      expect.objectContaining({ code: 'ORDER_VELOCITY', points: 25 })
    );
    expect(orders.get('CODGUARD-DEMO-006').riskAssessment.reasons).not.toContainEqual(
      expect.objectContaining({ code: 'CUSTOMER_RTO_HISTORY' })
    );
    expect(orders.get('CODGUARD-DEMO-006').rtoCountedAt).toBeInstanceOf(Date);
    expect(orders.get('CODGUARD-DEMO-012').riskAssessment).toMatchObject({
      score: 75,
      level: 'HIGH',
      recommendedAction: 'Pause dispatch and manually verify the order details with the customer.',
    });
    expect(orders.get('CODGUARD-DEMO-012').riskAssessment.reasons.map(({ code }) => code)).toEqual([
      'HIGH_VALUE_COD',
      'ORDER_VELOCITY',
      'CUSTOMER_RTO_HISTORY',
    ]);
  });

  it('is idempotent and reports existing demo orders on repeated requests', async () => {
    const firstResult = await seedDemoOrders({ storeId });
    const secondResult = await seedDemoOrders({ storeId });

    expect(firstResult.createdCount).toBe(12);
    expect(secondResult).toMatchObject({
      createdCount: 0,
      alreadyPresentCount: 12,
      skippedCount: 0,
    });
    expect(Order.create).toHaveBeenCalledTimes(12);
    expect(Customer.findOneAndUpdate).toHaveBeenCalledTimes(12);
  });

  it('restores the intended status for an existing demo order', async () => {
    seededOrders.push({
      _id: new mongoose.Types.ObjectId(),
      storeId,
      externalOrderId: 'CODGUARD-DEMO-003',
      verificationStatus: 'CONFIRMED',
      rtoCountedAt: null,
      auditLog: [{ action: 'DEMO_ORDER_SEEDED' }],
    });

    await seedDemoOrders({ storeId });

    expect(Order.updateOne).toHaveBeenCalledWith(
      { _id: seededOrders[0]._id, storeId },
      expect.objectContaining({
        $set: expect.objectContaining({
          verificationStatus: 'PENDING_VERIFICATION',
        }),
      })
    );
  });

  it('does not overwrite a real order that collides with a demo identifier', async () => {
    seededOrders.push({
      storeId,
      externalOrderId: 'CODGUARD-DEMO-001',
      auditLog: [{ action: 'ORDER_CREATED' }],
    });

    const result = await seedDemoOrders({ storeId });

    expect(result).toMatchObject({
      createdCount: 11,
      alreadyPresentCount: 0,
      skippedCount: 1,
    });
    expect(Order.create.mock.calls.map(([orders]) => orders[0].externalOrderId)).not.toContain(
      'CODGUARD-DEMO-001'
    );
  });

  it('skips demo phones already used by the same store without changing customers', async () => {
    Customer.find.mockReturnValue(queryResult([{ phoneNormalized: '+923000000001' }]));

    const result = await seedDemoOrders({ storeId });

    expect(result).toMatchObject({
      createdCount: 11,
      skippedCount: 1,
    });
    expect(Customer.findOneAndUpdate).toHaveBeenCalledTimes(11);
  });

  it('requires a valid authenticated store ID', async () => {
    await expect(seedDemoOrders({ storeId: 'not-an-object-id' })).rejects.toMatchObject({
      statusCode: 400,
      code: 'INVALID_STORE_ID',
    });
    expect(Order.find).not.toHaveBeenCalled();
  });

  it('refuses seeding unless the selected database is the isolated local demo database', async () => {
    env.MONGO_URI = 'mongodb://remote.example/PracticeDB';

    await expect(seedDemoOrders({ storeId })).rejects.toMatchObject({
      code: 'DEMO_DATABASE_NOT_ISOLATED',
    });

    expect(Store.findById).not.toHaveBeenCalled();
    expect(Order.find).not.toHaveBeenCalled();
  });

  it('refuses to seed a store that is not marked as a demo store', async () => {
    Store.findById.mockReturnValueOnce(storeQuery({ isDemo: false }));

    await expect(seedDemoOrders({ storeId })).rejects.toMatchObject({
      code: 'DEMO_STORE_NOT_ISOLATED',
    });

    expect(Order.find).not.toHaveBeenCalled();
  });

  it('propagates database failures without reporting success', async () => {
    const databaseError = new Error('database unavailable');
    Order.find.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockRejectedValue(databaseError),
    });

    await expect(seedDemoOrders({ storeId })).rejects.toBe(databaseError);
    expect(Order.create).not.toHaveBeenCalled();
  });
});
