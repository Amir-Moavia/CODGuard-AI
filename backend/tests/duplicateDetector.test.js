import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import { Order } from '../src/models/Order.js';
import {
  DEFAULT_DUPLICATE_WINDOW_HOURS,
  findDuplicateOrder,
  MAX_DUPLICATE_CANDIDATES,
} from '../src/services/duplicateDetector.js';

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

describe('findDuplicateOrder', () => {
  const storeId = new mongoose.Types.ObjectId();
  const candidateOrderId = new mongoose.Types.ObjectId();
  const recentOrderId = new mongoose.Types.ObjectId();
  const olderOrderId = new mongoose.Types.ObjectId();
  const now = new Date('2026-12-12T12:00:00.000Z');
  const candidate = {
    storeId,
    phoneNormalized: '+923001234567',
    shippingAddress: { raw: '  House 12,  Street 4, Lahore ' },
    items: [{ name: ' Cotton Kurta ', quantity: 2 }],
    now,
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('detects an earlier order with the same normalized address', async () => {
    const query = createQuery([
      {
        _id: recentOrderId,
        shippingAddress: { raw: 'house 12, street 4, lahore' },
        items: [{ name: 'Different item', quantity: 1 }],
      },
    ]);
    vi.spyOn(Order, 'find').mockReturnValue(query);

    await expect(findDuplicateOrder(candidate)).resolves.toEqual({
      isDuplicate: true,
      duplicateOfOrderId: recentOrderId,
      matchType: 'ADDRESS',
    });
  });

  it('detects an earlier order with the same normalized item signature', async () => {
    const query = createQuery([
      {
        _id: recentOrderId,
        shippingAddress: { raw: 'Different address' },
        items: [
          { name: 'cotton   kurta', quantity: 2 },
        ],
      },
    ]);
    vi.spyOn(Order, 'find').mockReturnValue(query);

    await expect(findDuplicateOrder(candidate)).resolves.toMatchObject({
      isDuplicate: true,
      duplicateOfOrderId: recentOrderId,
      matchType: 'ITEMS',
    });
  });

  it('does not classify a same-phone order as duplicate if address and items differ', async () => {
    vi.spyOn(Order, 'find').mockReturnValue(
      createQuery([
        {
          _id: recentOrderId,
          shippingAddress: { raw: 'Another city, another street' },
          items: [{ name: 'Cotton Kurta', quantity: 1 }],
        },
      ])
    );

    await expect(
      findDuplicateOrder({
        ...candidate,
        items: [{ name: 'Cotton Kurta', quantity: 2 }],
      })
    ).resolves.toEqual({
      isDuplicate: false,
      duplicateOfOrderId: null,
      matchType: null,
    });
  });

  it('scopes candidate lookup to store, normalized phone, and configured time window', async () => {
    const query = createQuery([]);
    vi.spyOn(Order, 'find').mockReturnValue(query);

    await findDuplicateOrder({
      ...candidate,
      duplicateWindowHours: 6,
      candidateOrderId,
    });

    expect(Order.find).toHaveBeenCalledWith({
      storeId,
      phoneNormalized: '+923001234567',
      createdAt: {
        $gte: new Date(now.getTime() - 6 * 60 * 60 * 1000),
        $lte: now,
      },
      _id: { $ne: candidateOrderId },
    });
    expect(query.sort).toHaveBeenCalledWith({ createdAt: -1, _id: -1 });
    expect(query.limit).toHaveBeenCalledWith(MAX_DUPLICATE_CANDIDATES);
    expect(DEFAULT_DUPLICATE_WINDOW_HOURS).toBe(24);
  });

  it('selects the most recent qualifying duplicate and ignores a non-matching newer order', async () => {
    const query = createQuery([
      {
        _id: recentOrderId,
        shippingAddress: { raw: 'Unrelated address' },
        items: [{ name: 'Unrelated item', quantity: 1 }],
      },
      {
        _id: olderOrderId,
        shippingAddress: { raw: 'House 12, Street 4, Lahore' },
        items: [{ name: 'Different item', quantity: 1 }],
      },
      {
        _id: new mongoose.Types.ObjectId(),
        shippingAddress: { raw: 'house 12, street 4, lahore' },
        items: [],
      },
    ]);
    vi.spyOn(Order, 'find').mockReturnValue(query);

    const result = await findDuplicateOrder(candidate);

    expect(result.duplicateOfOrderId).toBe(olderOrderId);
  });

  it('does not treat the candidate document as a previous duplicate', async () => {
    const query = createQuery([
      {
        _id: candidateOrderId,
        shippingAddress: candidate.shippingAddress,
        items: candidate.items,
      },
    ]);
    vi.spyOn(Order, 'find').mockReturnValue(query);

    const result = await findDuplicateOrder({ ...candidate, candidateOrderId });

    expect(Order.find.mock.calls[0][0]._id).toEqual({ $ne: candidateOrderId });
    expect(result.isDuplicate).toBe(false);
  });

  it('does not treat empty addresses or item lists as matching signals', async () => {
    vi.spyOn(Order, 'find').mockReturnValue(
      createQuery([{ _id: recentOrderId, shippingAddress: { raw: '' }, items: [null] }])
    );

    await expect(
      findDuplicateOrder({
        ...candidate,
        shippingAddress: { raw: '   ' },
        items: [],
      })
    ).resolves.toMatchObject({ isDuplicate: false });
  });

  it('rejects invalid tenant, phone, and window inputs', async () => {
    const findSpy = vi.spyOn(Order, 'find');
    await expect(findDuplicateOrder({ ...candidate, storeId: 'invalid' })).rejects.toMatchObject({
      code: 'INVALID_STORE_ID',
    });
    await expect(
      findDuplicateOrder({ ...candidate, phoneNormalized: '+12025550123' })
    ).rejects.toMatchObject({ code: 'INVALID_PHONE_NUMBER' });
    await expect(
      findDuplicateOrder({ ...candidate, duplicateWindowHours: 0 })
    ).rejects.toMatchObject({ code: 'INVALID_DUPLICATE_WINDOW' });
    expect(findSpy).not.toHaveBeenCalled();
  });

  it('propagates database failures', async () => {
    const databaseError = new Error('orders query failed');
    vi.spyOn(Order, 'find').mockReturnValue({
      select: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      lean: vi.fn().mockRejectedValue(databaseError),
    });

    await expect(findDuplicateOrder(candidate)).rejects.toBe(databaseError);
  });
});
