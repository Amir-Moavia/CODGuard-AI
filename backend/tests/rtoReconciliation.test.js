import { afterEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import { Customer } from '../src/models/Customer.js';
import { Order } from '../src/models/Order.js';
import { reconcileHistoricalRtoCounts } from '../src/services/rtoReconciliationService.js';

const id = () => new mongoose.Types.ObjectId().toString();
const sameId = (left, right) => left?.toString() === right?.toString();

function createHarness({ orders, customers }) {
  const state = {
    orders: new Map(orders.map((order) => [order._id, structuredClone(order)])),
    customers: new Map(customers.map((customer) => [customer._id, structuredClone(customer)])),
  };
  const session = {
    withTransaction: vi.fn(async (callback) => {
      const snapshot = structuredClone(state);
      try {
        return await callback();
      } catch (error) {
        state.orders = snapshot.orders;
        state.customers = snapshot.customers;
        throw error;
      }
    }),
    endSession: vi.fn().mockResolvedValue(undefined),
  };

  vi.spyOn(mongoose, 'startSession').mockResolvedValue(session);
  vi.spyOn(Order, 'find').mockImplementation((filter) => {
    let rows = [...state.orders.values()].filter(
      (order) =>
        order.verificationStatus === filter.verificationStatus &&
        order.rtoCountedAt == null &&
        (!filter._id?.$gt || order._id > filter._id.$gt.toString())
    );
    const query = {
      select: vi.fn(() => query),
      sort: vi.fn(() => query),
      limit: vi.fn((limit) => {
        rows = rows.slice(0, limit);
        return query;
      }),
      lean: vi.fn(async () => structuredClone(rows)),
    };
    return query;
  });
  vi.spyOn(Order, 'countDocuments').mockImplementation(async (filter) =>
    [...state.orders.values()].filter(
      (order) => order.verificationStatus === filter.verificationStatus && order.rtoCountedAt
    ).length
  );
  vi.spyOn(Customer, 'find').mockImplementation((filter) => {
    const rows = [...state.customers.values()].filter((customer) =>
      filter.$or.some(
        (pair) => sameId(pair._id, customer._id) && sameId(pair.storeId, customer.storeId)
      )
    );
    const query = {
      select: vi.fn(() => query),
      lean: vi.fn().mockResolvedValue(structuredClone(rows)),
    };
    return query;
  });
  vi.spyOn(Order, 'findOneAndUpdate').mockImplementation(async (filter, update) => {
    const order = state.orders.get(filter._id.toString());
    if (
      !order ||
      !sameId(order.storeId, filter.storeId) ||
      !sameId(order.customerId, filter.customerId) ||
      order.verificationStatus !== filter.verificationStatus ||
      order.rtoCountedAt != null
    ) {
      return null;
    }
    Object.assign(order, update.$set);
    order.auditLog.push(structuredClone(update.$push.auditLog));
    return structuredClone(order);
  });
  vi.spyOn(Customer, 'findOneAndUpdate').mockImplementation(async (filter, update) => {
    const customer = state.customers.get(filter._id.toString());
    if (!customer || !sameId(customer.storeId, filter.storeId)) {
      return null;
    }
    customer.rtoCount += update.$inc.rtoCount;
    return structuredClone(customer);
  });
  return state;
}

describe('historical RTO reconciliation', () => {
  const storeId = id();
  const secondStoreId = id();
  const customerId = id();
  const missingCustomerId = id();
  const orderId = id();
  const crossStoreOrderId = id();
  const missingCustomerOrderId = id();

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function makeOrder(_id, overrides = {}) {
    return {
      _id,
      storeId,
      customerId,
      verificationStatus: 'RTO',
      rtoCountedAt: null,
      auditLog: [{ action: 'ORDER_CREATED' }],
      ...overrides,
    };
  }

  function makeCustomers() {
    return [
      { _id: customerId, storeId, rtoCount: 2 },
      { _id: missingCustomerId, storeId: secondStoreId, rtoCount: 1 },
    ];
  }

  it('produces a dry-run report and does not change order or customer records', async () => {
    const state = createHarness({
      orders: [
        makeOrder(orderId),
        makeOrder(crossStoreOrderId, { storeId, customerId: missingCustomerId }),
        makeOrder(missingCustomerOrderId, { customerId: null }),
      ],
      customers: makeCustomers(),
    });

    const report = await reconcileHistoricalRtoCounts();

    expect(report).toMatchObject({
      mode: 'dry-run',
      pendingCount: 3,
      alreadyCountedCount: 0,
      eligibleOrders: [
        { orderId, storeId, customerId, currentRtoCount: 2 },
      ],
      invalidAssociations: [
        { orderId: crossStoreOrderId, reason: 'CUSTOMER_NOT_FOUND_FOR_STORE' },
        { orderId: missingCustomerOrderId, reason: 'INVALID_CUSTOMER_ID' },
      ],
      appliedCount: 0,
    });
    expect(report.planHash).toMatch(/^[a-f0-9]{64}$/);
    expect(state.orders.get(orderId).rtoCountedAt).toBeNull();
    expect(state.customers.get(customerId).rtoCount).toBe(2);
    expect(Order.findOneAndUpdate).not.toHaveBeenCalled();
    expect(Customer.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('applies a reviewed plan once and is safe to rerun', async () => {
    const state = createHarness({
      orders: [makeOrder(orderId)],
      customers: makeCustomers(),
    });
    const dryRun = await reconcileHistoricalRtoCounts();

    const applied = await reconcileHistoricalRtoCounts({
      apply: true,
      confirmationHash: dryRun.planHash,
    });

    expect(applied).toMatchObject({ mode: 'apply', appliedCount: 1, skippedCount: 0 });
    expect(state.customers.get(customerId).rtoCount).toBe(3);
    expect(state.orders.get(orderId).rtoCountedAt).toBeInstanceOf(Date);
    expect(state.orders.get(orderId).auditLog.at(-1)).toMatchObject({
      action: 'RTO_COUNT_RECONCILED',
      actor: 'SYSTEM',
    });

    const nextDryRun = await reconcileHistoricalRtoCounts();
    expect(nextDryRun).toMatchObject({
      pendingCount: 0,
      alreadyCountedCount: 1,
      eligibleOrders: [],
    });
    const secondApply = await reconcileHistoricalRtoCounts({
      apply: true,
      confirmationHash: nextDryRun.planHash,
    });
    expect(secondApply.appliedCount).toBe(0);
    expect(state.customers.get(customerId).rtoCount).toBe(3);
  });

  it('refuses to apply when the reviewed plan no longer matches', async () => {
    createHarness({ orders: [makeOrder(orderId)], customers: makeCustomers() });
    const dryRun = await reconcileHistoricalRtoCounts();

    await expect(
      reconcileHistoricalRtoCounts({ apply: true, confirmationHash: 'invalid' })
    ).rejects.toMatchObject({ code: 'RTO_RECONCILIATION_PLAN_MISMATCH' });
    expect(dryRun.eligibleOrders).toHaveLength(1);
    expect(Order.findOneAndUpdate).not.toHaveBeenCalled();
  });
});
