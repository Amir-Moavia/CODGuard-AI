import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import { Customer } from '../src/models/Customer.js';
import { Order } from '../src/models/Order.js';
import {
  getOrderById,
  listOrders,
  updateOrderStatus,
} from '../src/services/orderService.js';

function createQuery(result) {
  const query = {
    sort: vi.fn(() => query),
    skip: vi.fn(() => query),
    limit: vi.fn(() => query),
    select: vi.fn(() => query),
    populate: vi.fn(() => query),
    lean: vi.fn().mockResolvedValue(result),
  };
  return query;
}

function createSessionQuery(result) {
  const query = {
    session: vi.fn(() => query),
    lean: vi.fn().mockResolvedValue(result),
  };
  return query;
}

describe('order management service', () => {
  const storeId = new mongoose.Types.ObjectId();
  const orderId = new mongoose.Types.ObjectId();
  const customerId = new mongoose.Types.ObjectId();
  const session = {
    withTransaction: vi.fn(async (callback) => callback()),
    endSession: vi.fn().mockResolvedValue(undefined),
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    session.withTransaction.mockClear();
    session.endSession.mockClear();
    vi.spyOn(mongoose, 'startSession').mockResolvedValue(session);
    vi.spyOn(Customer, 'find').mockReturnValue(createQuery([]));
    vi.spyOn(Order, 'find').mockReturnValue(createQuery([]));
    vi.spyOn(Order, 'countDocuments').mockResolvedValue(0);
    vi.spyOn(Order, 'findOne').mockResolvedValue(null);
    vi.spyOn(Order, 'findOneAndUpdate').mockResolvedValue(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('listOrders', () => {
    it('lists only the authenticated store orders with pagination defaults', async () => {
      const riskAssessment = {
        score: 40,
        level: 'MEDIUM',
        reasons: [{ code: 'INVALID_PHONE', points: 40 }],
        isDuplicate: false,
        duplicateOfOrderId: null,
      };
      const orders = [{ _id: orderId, storeId, riskAssessment }];
      const query = createQuery(orders);
      vi.spyOn(Order, 'find').mockReturnValue(query);
      vi.spyOn(Order, 'countDocuments').mockResolvedValue(1);

      const result = await listOrders({ storeId });

      expect(Order.find).toHaveBeenCalledWith({ storeId });
      expect(query.sort).toHaveBeenCalledWith({ createdAt: -1, _id: -1 });
      expect(query.skip).toHaveBeenCalledWith(0);
      expect(query.limit).toHaveBeenCalledWith(20);
      expect(result).toEqual({
        orders,
        pagination: {
          page: 1,
          limit: 20,
          total: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });
      expect(result.orders[0].riskAssessment).toEqual(riskAssessment);
    });

    it('applies status and stored risk-level filters without calculating risk', async () => {
      const query = createQuery([]);
      vi.spyOn(Order, 'find').mockReturnValue(query);
      vi.spyOn(Order, 'countDocuments').mockResolvedValue(0);

      await listOrders({
        storeId,
        status: 'CONFIRMED',
        riskLevel: 'HIGH',
      });

      expect(Order.find).toHaveBeenCalledWith({
        storeId,
        verificationStatus: 'CONFIRMED',
        'riskAssessment.level': 'HIGH',
      });
    });

    it('searches order and customer fields with a store-scoped customer lookup', async () => {
      const query = createQuery([]);
      const customerQuery = createQuery([{ _id: customerId }]);
      vi.spyOn(Customer, 'find').mockReturnValue(customerQuery);
      vi.spyOn(Order, 'find').mockReturnValue(query);
      vi.spyOn(Order, 'countDocuments').mockResolvedValue(0);

      await listOrders({ storeId, search: 'hamza' });

      const customerFilter = Customer.find.mock.calls[0][0];
      expect(customerFilter.storeId).toBe(storeId);
      expect(customerFilter.$or).toEqual([
        { name: /hamza/i },
        { phoneNormalized: /hamza/i },
      ]);
      const orderFilter = Order.find.mock.calls[0][0];
      expect(orderFilter.storeId).toBe(storeId);
      expect(orderFilter.$or).toContainEqual({ customerId: { $in: [customerId] } });
      expect(orderFilter.$or).toContainEqual({ externalOrderId: /hamza/i });
      expect(Order.countDocuments).toHaveBeenCalledWith(orderFilter);
    });

    it('applies requested pagination and returns total-page metadata', async () => {
      const query = createQuery([]);
      vi.spyOn(Order, 'find').mockReturnValue(query);
      vi.spyOn(Order, 'countDocuments').mockResolvedValue(23);

      const result = await listOrders({ storeId, page: '2', limit: '10' });

      expect(query.skip).toHaveBeenCalledWith(10);
      expect(query.limit).toHaveBeenCalledWith(10);
      expect(result.pagination).toMatchObject({
        page: 2,
        limit: 10,
        total: 23,
        totalPages: 3,
        hasNextPage: true,
        hasPreviousPage: true,
      });
    });

    it('allows the configured maximum page size', async () => {
      const query = createQuery([]);
      vi.spyOn(Order, 'find').mockReturnValue(query);

      await listOrders({ storeId, limit: 100 });

      expect(query.limit).toHaveBeenCalledWith(100);
    });

    it('treats search text literally instead of as a regular expression', async () => {
      const customerQuery = createQuery([]);
      vi.spyOn(Customer, 'find').mockReturnValue(customerQuery);
      vi.spyOn(Order, 'find').mockReturnValue(createQuery([]));

      await listOrders({ storeId, search: 'a.*' });

      expect(Customer.find.mock.calls[0][0].$or[0].name).toEqual(/a\.\*/i);
      expect(Order.find.mock.calls[0][0].$or[0].externalOrderId).toEqual(/a\.\*/i);
    });

    it.each([
      { status: 'NOT_A_STATUS' },
      { riskLevel: 'CRITICAL' },
      { limit: '101' },
      { page: '0' },
      { search: '  ' },
    ])('rejects invalid filters %j', async (filters) => {
      await expect(listOrders({ storeId, ...filters })).rejects.toMatchObject({
        statusCode: 400,
        code: 'INVALID_ORDER_FILTERS',
      });
      expect(Order.find).not.toHaveBeenCalled();
    });

    it('rejects page values whose calculated offset is not a safe integer', async () => {
      await expect(
        listOrders({ storeId, page: Number.MAX_SAFE_INTEGER, limit: 100 })
      ).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_PAGINATION' });
      expect(Order.find).not.toHaveBeenCalled();
    });
  });

  describe('getOrderById', () => {
    it('returns an order with store-matched customer data and its audit log', async () => {
      const order = {
        _id: orderId,
        storeId,
        customerId: { _id: customerId, name: 'Hamza Tariq' },
        riskAssessment: {
          score: 35,
          level: 'MEDIUM',
          reasons: [{ code: 'DUPLICATE_ORDER', points: 35 }],
          isDuplicate: true,
          duplicateOfOrderId: new mongoose.Types.ObjectId(),
        },
        auditLog: [{ action: 'ORDER_CREATED', actor: 'MERCHANT' }],
      };
      const query = createQuery(order);
      vi.spyOn(Order, 'findOne').mockReturnValue(query);

      const result = await getOrderById({ storeId, orderId: orderId.toString() });

      expect(Order.findOne).toHaveBeenCalledWith({ _id: orderId, storeId });
      expect(query.populate).toHaveBeenCalledWith(
        expect.objectContaining({
          path: 'customerId',
          match: { storeId },
          select: expect.stringContaining('phoneNormalized'),
        })
      );
      expect(result).toBe(order);
      expect(result.riskAssessment).toEqual(order.riskAssessment);
      expect(result.auditLog).toEqual(order.auditLog);
    });

    it('returns the same not-found error for absent or cross-store orders', async () => {
      vi.spyOn(Order, 'findOne').mockReturnValue(createQuery(null));

      await expect(
        getOrderById({ storeId, orderId: orderId.toString() })
      ).rejects.toMatchObject({ statusCode: 404, code: 'ORDER_NOT_FOUND' });
      expect(Order.findOne).toHaveBeenCalledWith({ _id: orderId, storeId });
    });

    it('rejects invalid order IDs before querying', async () => {
      await expect(getOrderById({ storeId, orderId: 'not-an-id' })).rejects.toMatchObject({
        statusCode: 400,
        code: 'INVALID_ORDER_ID',
      });
      expect(Order.findOne).not.toHaveBeenCalled();
    });
  });

  describe('updateOrderStatus', () => {
    it('updates status atomically and appends the previous and new statuses to the audit log', async () => {
      vi.spyOn(Order, 'findOne').mockReturnValue(createSessionQuery({
        verificationStatus: 'PENDING_VERIFICATION',
      }));
      const updatedOrder = { _id: orderId, verificationStatus: 'CONFIRMED' };
      vi.spyOn(Order, 'findOneAndUpdate').mockResolvedValue(updatedOrder);

      const result = await updateOrderStatus({
        storeId,
        orderId: orderId.toString(),
        status: 'CONFIRMED',
        actor: 'merchant-user-id',
      });

      expect(Order.findOne).toHaveBeenCalledWith({ _id: orderId, storeId });
      const [filter, update, options] = Order.findOneAndUpdate.mock.calls[0];
      expect(filter).toEqual({
        _id: orderId,
        storeId,
        verificationStatus: 'PENDING_VERIFICATION',
        rtoCountedAt: null,
      });
      expect(update.$set).toEqual({ verificationStatus: 'CONFIRMED' });
      expect(update.$push.auditLog).toMatchObject({
        action: 'ORDER_STATUS_UPDATED',
        actor: 'merchant-user-id',
        note: 'Status changed from PENDING_VERIFICATION to CONFIRMED',
      });
      expect(update.$push.auditLog.timestamp).toBeInstanceOf(Date);
      expect(options).toEqual({ new: true, runValidators: true, session });
      expect(result).toBe(updatedOrder);
      expect(session.withTransaction).toHaveBeenCalledOnce();
      expect(session.endSession).toHaveBeenCalledOnce();
    });

    it('allows any schema-defined status without enforcing transition rules', async () => {
      vi.spyOn(Order, 'findOne').mockReturnValue(createSessionQuery({
        verificationStatus: 'CANCELLED',
      }));
      vi.spyOn(Order, 'findOneAndUpdate').mockResolvedValue({
        _id: orderId,
        verificationStatus: 'CONFIRMED',
      });

      await updateOrderStatus({
        storeId,
        orderId: orderId.toString(),
        status: 'CONFIRMED',
      });

      expect(Order.findOneAndUpdate.mock.calls[0][0]).toMatchObject({
        verificationStatus: 'CANCELLED',
      });
      expect(Order.findOneAndUpdate.mock.calls[0][1].$set).toEqual({
        verificationStatus: 'CONFIRMED',
      });
    });

    it('accepts RTO as a schema-defined status', async () => {
      vi.spyOn(Order, 'findOne').mockReturnValue(createSessionQuery({
        verificationStatus: 'CONFIRMED',
        customerId,
        rtoCountedAt: null,
      }));
      vi.spyOn(Order, 'findOneAndUpdate').mockResolvedValue({
        _id: orderId,
        verificationStatus: 'RTO',
      });
      vi.spyOn(Customer, 'findOneAndUpdate').mockResolvedValue({ _id: customerId });

      await updateOrderStatus({
        storeId,
        orderId: orderId.toString(),
        status: 'RTO',
      });

      expect(Customer.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: customerId, storeId },
        { $inc: { rtoCount: 1 } },
        { new: true, runValidators: true, session }
      );
    });

    it('rejects invalid status values before database queries', async () => {
      await expect(
        updateOrderStatus({
          storeId,
          orderId: orderId.toString(),
          status: 'PROCESSING',
        })
      ).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_ORDER_STATUS' });
      expect(Order.findOne).not.toHaveBeenCalled();
    });

    it('returns not found when the scoped order does not exist', async () => {
      vi.spyOn(Order, 'findOne').mockReturnValue(createSessionQuery(null));

      await expect(
        updateOrderStatus({
          storeId,
          orderId: orderId.toString(),
          status: 'CANCELLED',
        })
      ).rejects.toMatchObject({ statusCode: 404, code: 'ORDER_NOT_FOUND' });
      expect(Order.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('reports concurrent status changes rather than appending a stale audit event', async () => {
      vi.spyOn(Order, 'findOne').mockReturnValue(createSessionQuery({
        verificationStatus: 'PENDING_VERIFICATION',
      }));
      vi.spyOn(Order, 'findOneAndUpdate').mockResolvedValue(null);

      await expect(
        updateOrderStatus({
          storeId,
          orderId: orderId.toString(),
          status: 'CANCELLED',
        })
      ).rejects.toMatchObject({ statusCode: 409, code: 'ORDER_STATUS_CONFLICT' });
    });

    it('propagates database errors', async () => {
      const databaseError = new Error('order database unavailable');
      vi.spyOn(Order, 'findOne').mockReturnValue({
        session: vi.fn(() => ({
          lean: vi.fn().mockRejectedValue(databaseError),
        })),
      });

      await expect(
        updateOrderStatus({
          storeId,
          orderId: orderId.toString(),
          status: 'CANCELLED',
        })
      ).rejects.toBe(databaseError);
    });
  });
});
