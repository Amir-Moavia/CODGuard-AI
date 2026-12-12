import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import { Order } from '../src/models/Order.js';
import {
  detectOrderVelocity,
  VELOCITY_ORDER_THRESHOLD,
} from '../src/services/velocityDetector.js';

function createQuery(results) {
  const query = {
    select: vi.fn(() => query),
    sort: vi.fn(() => query),
    limit: vi.fn(() => query),
    session: vi.fn(() => query),
    lean: vi.fn().mockResolvedValue(results),
  };
  return query;
}

describe('detectOrderVelocity', () => {
  const storeId = new mongoose.Types.ObjectId();
  const candidateOrderId = new mongoose.Types.ObjectId();
  const now = new Date('2026-12-12T12:00:00.000Z');
  const options = {
    storeId,
    phoneNormalized: '+923001234567',
    now,
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not flag one previous order plus the incoming candidate', async () => {
    vi.spyOn(Order, 'find').mockReturnValue(createQuery([{ _id: new mongoose.Types.ObjectId() }]));

    await expect(detectOrderVelocity(options)).resolves.toEqual({
      ordersIncludingCandidate: 2,
      isVelocitySpike: false,
    });
  });

  it('flags two previous orders plus the incoming candidate', async () => {
    vi.spyOn(Order, 'find').mockReturnValue(
      createQuery([
        { _id: new mongoose.Types.ObjectId() },
        { _id: new mongoose.Types.ObjectId() },
      ])
    );

    await expect(detectOrderVelocity(options)).resolves.toEqual({
      ordersIncludingCandidate: 3,
      isVelocitySpike: true,
    });
  });

  it('flags three previous orders plus the candidate with a bounded query', async () => {
    const query = createQuery([
      { _id: new mongoose.Types.ObjectId() },
      { _id: new mongoose.Types.ObjectId() },
    ]);
    vi.spyOn(Order, 'find').mockReturnValue(query);

    const result = await detectOrderVelocity({
      ...options,
      candidateOrderId,
      windowHours: 24,
    });

    expect(result.isVelocitySpike).toBe(true);
    expect(result.ordersIncludingCandidate).toBe(VELOCITY_ORDER_THRESHOLD);
    expect(query.limit).toHaveBeenCalledWith(2);
    expect(Order.find.mock.calls[0][0]._id).toEqual({ $ne: candidateOrderId });
  });

  it('scopes velocity counts to the same store and normalized phone', async () => {
    vi.spyOn(Order, 'find').mockReturnValue(createQuery([]));

    await detectOrderVelocity(options);

    expect(Order.find).toHaveBeenCalledWith(
      expect.objectContaining({
        storeId,
        phoneNormalized: '+923001234567',
      })
    );
    expect(Order.find.mock.calls[0][0].createdAt).toEqual({
      $gte: new Date(now.getTime() - 24 * 60 * 60 * 1000),
      $lte: now,
    });
  });

  it('uses the configured time window and excludes out-of-window orders in the query', async () => {
    const query = createQuery([]);
    vi.spyOn(Order, 'find').mockReturnValue(query);

    await detectOrderVelocity({ ...options, windowHours: 8 });

    expect(Order.find.mock.calls[0][0].createdAt).toEqual({
      $gte: new Date(now.getTime() - 8 * 60 * 60 * 1000),
      $lte: now,
    });
    expect(query.sort).toHaveBeenCalledWith({ createdAt: -1, _id: -1 });
    expect(query.limit).toHaveBeenCalledWith(2);
  });

  it('detects velocity independently of duplicate matching', async () => {
    vi.spyOn(Order, 'find').mockReturnValue(
      createQuery([
        { _id: new mongoose.Types.ObjectId() },
        { _id: new mongoose.Types.ObjectId() },
      ])
    );

    const result = await detectOrderVelocity(options);

    expect(result.isVelocitySpike).toBe(true);
    expect(result).not.toHaveProperty('isDuplicate');
    expect(result).not.toHaveProperty('duplicateOfOrderId');
  });

  it('rejects invalid tenant, phone, and window inputs', async () => {
    const findSpy = vi.spyOn(Order, 'find');
    await expect(detectOrderVelocity({ ...options, storeId: 'invalid' })).rejects.toMatchObject({
      code: 'INVALID_STORE_ID',
    });
    await expect(
      detectOrderVelocity({ ...options, phoneNormalized: '+12025550123' })
    ).rejects.toMatchObject({ code: 'INVALID_PHONE_NUMBER' });
    await expect(detectOrderVelocity({ ...options, windowHours: 0 })).rejects.toMatchObject({
      code: 'INVALID_VELOCITY_WINDOW',
    });
    expect(findSpy).not.toHaveBeenCalled();
  });

  it('propagates database failures', async () => {
    const databaseError = new Error('velocity query failed');
    vi.spyOn(Order, 'find').mockReturnValue({
      select: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      lean: vi.fn().mockRejectedValue(databaseError),
    });

    await expect(detectOrderVelocity(options)).rejects.toBe(databaseError);
  });
});
