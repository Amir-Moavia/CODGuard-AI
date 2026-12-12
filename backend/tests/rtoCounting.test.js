import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import { Customer } from '../src/models/Customer.js';
import { Order } from '../src/models/Order.js';
import { updateOrderStatus } from '../src/services/orderService.js';

const id = () => new mongoose.Types.ObjectId().toString();
const sameId = (left, right) => left?.toString() === right?.toString();

function createHarness({
  orders = [],
  customers = [],
  failCustomerUpdate = false,
  failOrderUpdate = false,
} = {}) {
  const state = {
    orders: new Map(orders.map((order) => [order._id, structuredClone(order)])),
    customers: new Map(customers.map((customer) => [customer._id, structuredClone(customer)])),
  };
  let transactionQueue = Promise.resolve();
  const session = {
    withTransaction: vi.fn(async (callback) => {
      const previous = transactionQueue;
      let release;
      transactionQueue = new Promise((resolve) => {
        release = resolve;
      });
      await previous;
      const snapshot = structuredClone(state);
      try {
        return await callback();
      } catch (error) {
        state.orders = snapshot.orders;
        state.customers = snapshot.customers;
        throw error;
      } finally {
        release();
      }
    }),
    endSession: vi.fn().mockResolvedValue(undefined),
  };

  vi.spyOn(mongoose, 'startSession').mockResolvedValue(session);
  vi.spyOn(Order, 'findOne').mockImplementation((filter) => {
    const query = {
      session: vi.fn(() => query),
      lean: vi.fn(async () => {
        const order = state.orders.get(filter._id.toString());
        return order && sameId(order.storeId, filter.storeId)
          ? structuredClone(order)
          : null;
      }),
    };
    return query;
  });
  vi.spyOn(Order, 'findOneAndUpdate').mockImplementation(async (filter, update) => {
    if (failOrderUpdate) {
      throw new Error('audit write failed');
    }
    const order = state.orders.get(filter._id.toString());
    if (
      !order ||
      !sameId(order.storeId, filter.storeId) ||
      order.verificationStatus !== filter.verificationStatus ||
      (order.rtoCountedAt?.getTime() ?? null) !==
        (filter.rtoCountedAt?.getTime() ?? filter.rtoCountedAt)
    ) {
      return null;
    }
    Object.assign(order, update.$set);
    order.auditLog.push(structuredClone(update.$push.auditLog));
    return structuredClone(order);
  });
  vi.spyOn(Customer, 'findOneAndUpdate').mockImplementation(async (filter, update) => {
    if (failCustomerUpdate) {
      throw new Error('customer write failed');
    }
    const customer = state.customers.get(filter._id.toString());
    if (!customer || !sameId(customer.storeId, filter.storeId)) {
      return null;
    }
    customer.rtoCount += update.$inc.rtoCount;
    return structuredClone(customer);
  });

  return { state, session };
}

describe('transactional RTO counting', () => {
  const storeId = id();
  const customerId = id();
  const otherCustomerId = id();
  const orderId = id();

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function makeOrder(overrides = {}) {
    return {
      _id: orderId,
      storeId,
      customerId,
      verificationStatus: 'CONFIRMED',
      rtoCountedAt: null,
      auditLog: [{ action: 'ORDER_CREATED' }],
      ...overrides,
    };
  }

  function makeCustomer(overrides = {}) {
    return { _id: customerId, storeId, rtoCount: 0, ...overrides };
  }

  async function setStatus(requestOrderId, status = 'RTO') {
    return updateOrderStatus({ storeId, orderId: requestOrderId, status });
  }

  it('counts the first transition to RTO once and records the audit event', async () => {
    const { state } = createHarness({
      orders: [makeOrder()],
      customers: [makeCustomer()],
    });

    await setStatus(orderId);

    expect(state.customers.get(customerId).rtoCount).toBe(1);
    expect(state.orders.get(orderId).verificationStatus).toBe('RTO');
    expect(state.orders.get(orderId).rtoCountedAt).toBeInstanceOf(Date);
    expect(state.orders.get(orderId).auditLog.at(-1)).toMatchObject({
      action: 'ORDER_STATUS_UPDATED',
      note: 'Status changed from CONFIRMED to RTO',
    });
  });

  it('does not increment for repeated RTO updates or after leaving and returning', async () => {
    const { state } = createHarness({
      orders: [makeOrder()],
      customers: [makeCustomer()],
    });

    await setStatus(orderId);
    await setStatus(orderId);
    await setStatus(orderId, 'CONFIRMED');
    await setStatus(orderId);

    expect(state.customers.get(customerId).rtoCount).toBe(1);
    expect(state.orders.get(orderId).rtoCountedAt).toBeInstanceOf(Date);
    expect(state.orders.get(orderId).auditLog).toHaveLength(5);
  });

  it('counts separate RTO orders independently for the same customer', async () => {
    const secondOrderId = id();
    const { state } = createHarness({
      orders: [makeOrder(), makeOrder({ _id: secondOrderId })],
      customers: [makeCustomer()],
    });

    await setStatus(orderId);
    await setStatus(secondOrderId);

    expect(state.customers.get(customerId).rtoCount).toBe(2);
  });

  it('keeps customer counts independent', async () => {
    const secondOrderId = id();
    const { state } = createHarness({
      orders: [makeOrder(), makeOrder({ _id: secondOrderId, customerId: otherCustomerId })],
      customers: [
        makeCustomer(),
        makeCustomer({ _id: otherCustomerId, rtoCount: 4 }),
      ],
    });

    await setStatus(orderId);
    await setStatus(secondOrderId);

    expect(state.customers.get(customerId).rtoCount).toBe(1);
    expect(state.customers.get(otherCustomerId).rtoCount).toBe(5);
  });

  it('rejects cross-store customer associations and leaves order state unchanged', async () => {
    const otherStoreId = id();
    const { state } = createHarness({
      orders: [makeOrder()],
      customers: [makeCustomer({ storeId: otherStoreId })],
    });

    await expect(setStatus(orderId)).rejects.toMatchObject({
      code: 'ORDER_CUSTOMER_NOT_FOUND',
      statusCode: 409,
    });
    expect(state.customers.get(customerId).rtoCount).toBe(0);
    expect(state.orders.get(orderId).verificationStatus).toBe('CONFIRMED');
    expect(state.orders.get(orderId).rtoCountedAt).toBeNull();
    expect(state.orders.get(orderId).auditLog).toHaveLength(1);
  });

  it('rejects a missing customer association without persisting status or audit changes', async () => {
    const { state } = createHarness({
      orders: [makeOrder({ customerId: null })],
      customers: [makeCustomer()],
    });

    await expect(setStatus(orderId)).rejects.toMatchObject({
      code: 'ORDER_CUSTOMER_NOT_FOUND',
      statusCode: 409,
    });
    expect(state.orders.get(orderId).verificationStatus).toBe('CONFIRMED');
    expect(state.orders.get(orderId).auditLog).toHaveLength(1);
    expect(state.customers.get(customerId).rtoCount).toBe(0);
  });

  it('rolls back status, marker, and audit changes if the customer update fails', async () => {
    const { state } = createHarness({
      orders: [makeOrder()],
      customers: [makeCustomer()],
      failCustomerUpdate: true,
    });

    await expect(setStatus(orderId)).rejects.toThrow('customer write failed');
    expect(state.orders.get(orderId)).toMatchObject({
      verificationStatus: 'CONFIRMED',
      rtoCountedAt: null,
      auditLog: [{ action: 'ORDER_CREATED' }],
    });
    expect(state.customers.get(customerId).rtoCount).toBe(0);
  });

  it('rolls back when the status and audit write fails', async () => {
    const { state } = createHarness({
      orders: [makeOrder()],
      customers: [makeCustomer()],
      failOrderUpdate: true,
    });

    await expect(setStatus(orderId)).rejects.toThrow('audit write failed');
    expect(state.orders.get(orderId).verificationStatus).toBe('CONFIRMED');
    expect(state.orders.get(orderId).auditLog).toHaveLength(1);
    expect(state.customers.get(customerId).rtoCount).toBe(0);
  });

  it('serializes concurrent RTO transitions so the contribution is counted once', async () => {
    const { state } = createHarness({
      orders: [makeOrder()],
      customers: [makeCustomer()],
    });

    await Promise.all([setStatus(orderId), setStatus(orderId)]);

    expect(state.customers.get(customerId).rtoCount).toBe(1);
    expect(state.orders.get(orderId).auditLog).toHaveLength(3);
  });
});
