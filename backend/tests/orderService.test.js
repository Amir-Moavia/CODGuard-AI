import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import { Customer } from '../src/models/Customer.js';
import { Order } from '../src/models/Order.js';
import { Store } from '../src/models/Store.js';
import { createOrder } from '../src/services/orderService.js';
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

describe('createOrder service', () => {
  const storeId = new mongoose.Types.ObjectId();
  const customerId = new mongoose.Types.ObjectId();
  const orderId = new mongoose.Types.ObjectId();
  const session = {
    withTransaction: vi.fn(async (callback) => callback()),
    endSession: vi.fn().mockResolvedValue(undefined),
  };
  const validOrderData = {
    externalOrderId: 'PK-1042',
    customerName: 'Hamza Tariq',
    phone: '03001234567',
    shippingAddress: 'House 14, Street 6, DHA Phase 5, Lahore',
    items: [{ name: 'Leather Jacket', quantity: 1, pricePKR: 1200 }],
    totalAmountPKR: 1200,
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    session.withTransaction.mockClear();
    session.endSession.mockClear();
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
      { _id: orderId, ...order },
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
  });

  it('creates a new customer and an order scoped to the supplied store', async () => {
    const order = await createOrder({ storeId, orderData: validOrderData });

    expect(Customer.findOneAndUpdate).toHaveBeenCalledWith(
      { storeId, phoneNormalized: '+923001234567' },
      {
        $set: { name: 'Hamza Tariq' },
        $setOnInsert: { storeId, phoneNormalized: '+923001234567' },
        $inc: { totalOrders: 1 },
        $currentDate: { lastOrderAt: true },
      },
      expect.objectContaining({ upsert: true, session })
    );
    expect(Order.create).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          storeId,
          customerId,
          externalOrderId: 'PK-1042',
          phoneRaw: '03001234567',
          phoneNormalized: '+923001234567',
          verificationStatus: 'PENDING_VERIFICATION',
          riskAssessment: {
            score: 0,
            level: 'LOW',
            reasons: [],
            recommendedAction: 'Proceed with standard verification; no elevated risk signals were detected.',
            isDuplicate: false,
            duplicateOfOrderId: null,
          },
          auditLog: [
            expect.objectContaining({
              action: 'ORDER_CREATED',
              actor: 'MERCHANT',
            }),
          ],
        }),
      ],
      { session }
    );
    expect(order._id).toBe(orderId);
  });

  it('assesses customer history, store settings, duplicate, and velocity before persistence', async () => {
    const duplicateOrderId = new mongoose.Types.ObjectId();
    Store.findById.mockReturnValue(
      createStoreQuery({
        settings: {
          highValueThresholdPKR: 10000,
          duplicateWindowHours: 8,
        },
      })
    );
    Customer.findOneAndUpdate.mockResolvedValue({ _id: customerId, rtoCount: 1 });
    findDuplicateOrder.mockResolvedValue({
      isDuplicate: true,
      duplicateOfOrderId: duplicateOrderId,
      matchType: 'ADDRESS',
    });
    detectOrderVelocity.mockResolvedValue({
      ordersIncludingCandidate: 3,
      isVelocitySpike: true,
    });

    await createOrder({
      storeId,
      orderData: { ...validOrderData, totalAmountPKR: 10000 },
    });

    expect(findDuplicateOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        storeId,
        phoneNormalized: '+923001234567',
        duplicateWindowHours: 8,
        session,
      })
    );
    expect(detectOrderVelocity).toHaveBeenCalledWith(
      expect.objectContaining({
        storeId,
        phoneNormalized: '+923001234567',
        windowHours: 8,
        session,
      })
    );
    expect(Order.create.mock.calls[0][0][0].riskAssessment).toEqual({
      score: 85,
      level: 'HIGH',
      reasons: [
        {
          code: 'HIGH_VALUE_COD',
          points: 20,
          message: 'COD amount meets or exceeds the store high-value threshold.',
        },
        {
          code: 'DUPLICATE_ORDER',
          points: 35,
          message: 'A similar recent order exists for this phone number.',
        },
        {
          code: 'CUSTOMER_RTO_HISTORY',
          points: 30,
          message: 'Customer has at least one historical return-to-origin order.',
        },
      ],
      recommendedAction: 'Pause dispatch and manually verify the order details with the customer.',
      isDuplicate: true,
      duplicateOfOrderId: duplicateOrderId,
    });
  });

  it('associates an existing customer using storeId and normalized phone', async () => {
    const existingCustomer = { _id: customerId, name: 'Old Name' };
    Customer.findOneAndUpdate.mockResolvedValue(existingCustomer);

    const order = await createOrder({
      storeId,
      orderData: { ...validOrderData, phone: '+923001234567', customerName: 'New Name' },
    });

    expect(Customer.findOneAndUpdate).toHaveBeenCalledWith(
      { storeId, phoneNormalized: '+923001234567' },
      expect.objectContaining({
        $set: { name: 'New Name' },
        $inc: { totalOrders: 1 },
      }),
      expect.objectContaining({ upsert: true, session })
    );
    expect(Order.create.mock.calls[0][0][0].customerId).toBe(existingCustomer._id);
    expect(order.customerId).toBe(customerId);
  });

  it('stores an incomplete address with its completeness metadata', async () => {
    await createOrder({
      storeId,
      orderData: { ...validOrderData, shippingAddress: 'Karachi' },
    });

    expect(Order.create.mock.calls[0][0][0].shippingAddress).toMatchObject({
      raw: 'Karachi',
      isComplete: false,
      missingFields: ['raw'],
    });
  });

  it('rejects invalid phone numbers before database operations', async () => {
    await expect(
      createOrder({
        storeId,
        orderData: { ...validOrderData, phone: '+12025550123' },
      })
    ).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_PHONE_NUMBER' });

    expect(mongoose.startSession).not.toHaveBeenCalled();
    expect(Customer.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('rejects invalid order data before database operations', async () => {
    await expect(
      createOrder({
        storeId,
        orderData: { ...validOrderData, totalAmountPKR: -1 },
      })
    ).rejects.toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });

    expect(mongoose.startSession).not.toHaveBeenCalled();
  });

  it('requires an authenticated store ID', async () => {
    await expect(createOrder({ orderData: validOrderData })).rejects.toMatchObject({
      statusCode: 404,
      code: 'STORE_NOT_FOUND',
    });
    expect(mongoose.startSession).not.toHaveBeenCalled();
  });

  it('fails and ends the session when the scoped store cannot be loaded', async () => {
    Store.findById.mockReturnValue(createStoreQuery(null));

    await expect(createOrder({ storeId, orderData: validOrderData })).rejects.toMatchObject({
      statusCode: 404,
      code: 'STORE_NOT_FOUND',
    });
    expect(Customer.findOneAndUpdate).not.toHaveBeenCalled();
    expect(Order.create).not.toHaveBeenCalled();
    expect(session.endSession).toHaveBeenCalledOnce();
  });

  it('ends the session and propagates database failures', async () => {
    const databaseError = new Error('Customer database write failed');
    Customer.findOneAndUpdate.mockRejectedValue(databaseError);

    await expect(createOrder({ storeId, orderData: validOrderData })).rejects.toBe(
      databaseError
    );
    expect(session.endSession).toHaveBeenCalledOnce();
    expect(Order.create).not.toHaveBeenCalled();
  });
});
