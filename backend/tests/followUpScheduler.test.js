import { afterEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import { Order } from '../src/models/Order.js';
import { Store } from '../src/models/Store.js';
import { runFollowUpCycle } from '../src/services/orderService.js';

describe('follow-up scheduler', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('schedules once without incrementing attempts or claiming delivery', async () => {
    const storeId = new mongoose.Types.ObjectId();
    const order = {
      _id: new mongoose.Types.ObjectId(),
      followUpCount: 0,
      followUpStatus: 'NOT_SCHEDULED',
      nextFollowUpAt: null,
    };
    let pending = false;
    vi.spyOn(Store, 'findById').mockReturnValue({
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue({
        settings: { followUpIntervalMinutes: 45, maxFollowUps: 2 },
      }),
    });
    vi.spyOn(Order, 'find').mockImplementation(() => ({
      select: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue(pending ? [] : [order]),
    }));
    vi.spyOn(Order, 'updateOne').mockImplementation(async (_filter, update) => {
      pending = true;
      order.followUpStatus = update.$set.followUpStatus;
      order.nextFollowUpAt = update.$set.nextFollowUpAt;
      return { modifiedCount: 1 };
    });

    const first = await runFollowUpCycle({ storeId });
    const second = await runFollowUpCycle({ storeId });

    expect(first).toMatchObject({
      scheduledCount: 1,
      deliveryStatus: 'PENDING',
      deliveryImplemented: false,
      nextRunAfterMinutes: 45,
    });
    expect(second.scheduledCount).toBe(0);
    expect(Order.updateOne).toHaveBeenCalledOnce();
    const [filter, update] = Order.updateOne.mock.calls[0];
    expect(filter).toMatchObject({
      _id: order._id,
      storeId,
      nextFollowUpAt: null,
      $or: [{ followUpStatus: 'NOT_SCHEDULED' }, { followUpStatus: { $exists: false } }],
    });
    expect(update.$set.followUpStatus).toBe('PENDING');
    expect(update.$inc).toBeUndefined();
  });
});
