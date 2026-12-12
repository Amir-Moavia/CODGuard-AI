import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import { Customer } from '../src/models/Customer.js';
import { Order } from '../src/models/Order.js';
import { Store } from '../src/models/Store.js';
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
    seededOrders.length = 0;
    session = {
      withTransaction: vi.fn(async (callback) => callback()),
      endSession: vi.fn().mockResolvedValue(undefined),
    };
    vi.spyOn(mongoose, 'startSession').mockResolvedValue(session);
    vi.spyOn(Store, 'findById').mockReturnValue(
      storeQuery({ settings: { highValueThresholdPKR: 15000, duplicateWindowHours: 24 } })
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
  });

  it('creates three store-scoped, valid demo orders with customers and audit entries', async () => {
    const result = await seedDemoOrders({ storeId });

    expect(result).toMatchObject({
      requestedCount: 3,
      createdCount: 3,
      alreadyPresentCount: 0,
      skippedCount: 0,
    });
    expect(result.orders).toHaveLength(3);
    expect(Order.create).toHaveBeenCalledTimes(3);

    for (const [index, [orders, options]] of Order.create.mock.calls.entries()) {
      const order = orders[0];
      expect(options).toEqual({ session });
      expect(order).toMatchObject({
        storeId,
        customerId,
        externalOrderId: `CODGUARD-DEMO-00${index + 1}`,
        phoneNormalized: expect.stringMatching(/^\+923\d{9}$/),
        shippingAddress: {
          isComplete: true,
          missingFields: [],
        },
        verificationStatus: 'PENDING_VERIFICATION',
        riskAssessment: {
          score: 0,
          level: 'LOW',
          reasons: [],
          isDuplicate: false,
          duplicateOfOrderId: null,
        },
        auditLog: [
          expect.objectContaining({
            action: 'DEMO_ORDER_SEEDED',
            actor: 'SYSTEM',
          }),
        ],
      });
      expect(order.shippingAddress.raw.trim().length).toBeGreaterThanOrEqual(15);
      expect(order.customerId).toBe(customerId);
    }

    expect(Customer.findOneAndUpdate).toHaveBeenCalledTimes(3);
    expect(Customer.findOneAndUpdate.mock.calls[0][1]).toMatchObject({
      $setOnInsert: {
        storeId,
        phoneNormalized: '+923000000001',
        name: 'Demo Customer 01',
      },
    });
    expect(Customer.findOneAndUpdate.mock.calls[0][1]).not.toHaveProperty('$set');
  });

  it('is idempotent and reports existing demo orders on repeated requests', async () => {
    const firstResult = await seedDemoOrders({ storeId });
    const secondResult = await seedDemoOrders({ storeId });

    expect(firstResult.createdCount).toBe(3);
    expect(secondResult).toMatchObject({
      createdCount: 0,
      alreadyPresentCount: 3,
      skippedCount: 0,
    });
    expect(Order.create).toHaveBeenCalledTimes(3);
    expect(Customer.findOneAndUpdate).toHaveBeenCalledTimes(3);
  });

  it('does not overwrite a real order that collides with a demo identifier', async () => {
    seededOrders.push({
      storeId,
      externalOrderId: 'CODGUARD-DEMO-001',
      auditLog: [{ action: 'ORDER_CREATED' }],
    });

    const result = await seedDemoOrders({ storeId });

    expect(result).toMatchObject({
      createdCount: 2,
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
      createdCount: 2,
      skippedCount: 1,
    });
    expect(Customer.findOneAndUpdate).toHaveBeenCalledTimes(2);
  });

  it('requires a valid authenticated store ID', async () => {
    await expect(seedDemoOrders({ storeId: 'not-an-object-id' })).rejects.toMatchObject({
      statusCode: 400,
      code: 'INVALID_STORE_ID',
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
