import mongoose from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import { Order } from '../models/Order.js';
import { normalizePakistaniPhoneNumber } from '../utils/phoneNormalizer.js';

export const DEFAULT_DUPLICATE_WINDOW_HOURS = 24;
export const MAX_DUPLICATE_CANDIDATES = 1000;

function validateStoreId(storeId) {
  if (
    !(storeId instanceof mongoose.Types.ObjectId) &&
    !(typeof storeId === 'string' && /^[a-f\d]{24}$/i.test(storeId))
  ) {
    throw new AppError('Store ID is invalid', 400, 'INVALID_STORE_ID');
  }
  return storeId instanceof mongoose.Types.ObjectId
    ? storeId
    : new mongoose.Types.ObjectId(storeId);
}

function validateWindowHours(windowHours) {
  if (typeof windowHours !== 'number' || !Number.isFinite(windowHours) || windowHours <= 0) {
    throw new AppError('Duplicate window must be a positive number', 400, 'INVALID_DUPLICATE_WINDOW');
  }
  return windowHours;
}

function normalizeText(value) {
  return typeof value === 'string' ? value.trim().toLowerCase().replace(/\s+/g, ' ') : '';
}

function normalizeAddress(address) {
  return normalizeText(address?.raw);
}

function itemSignature(items) {
  if (!Array.isArray(items) || items.length === 0) return '';

  const signature = items
    .map((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
      const { name, quantity } = item;
      const normalizedName = normalizeText(name);
      return normalizedName && Number.isSafeInteger(quantity) && quantity > 0
        ? [normalizedName, quantity]
        : null;
    })
    .filter(Boolean)
    .sort(([leftName, leftQuantity], [rightName, rightQuantity]) => {
      if (leftName !== rightName) return leftName < rightName ? -1 : 1;
      return leftQuantity - rightQuantity;
    });

  return signature.length ? JSON.stringify(signature) : '';
}

async function loadRecentOrders({ filter, session }) {
  let query = Order.find(filter)
    .select('_id shippingAddress.raw items createdAt')
    .sort({ createdAt: -1, _id: -1 })
    .limit(MAX_DUPLICATE_CANDIDATES);
  if (session) query = query.session(session);
  return query.lean();
}

export async function findDuplicateOrder({
  storeId,
  phoneNormalized,
  shippingAddress,
  items,
  duplicateWindowHours = DEFAULT_DUPLICATE_WINDOW_HOURS,
  candidateOrderId,
  now = new Date(),
  session,
} = {}) {
  const validatedStoreId = validateStoreId(storeId);
  const windowHours = validateWindowHours(duplicateWindowHours);
  let normalizedPhone;
  try {
    normalizedPhone = normalizePakistaniPhoneNumber(phoneNormalized);
  } catch (error) {
    if (error instanceof TypeError) {
      throw new AppError('Phone number is invalid', 400, 'INVALID_PHONE_NUMBER');
    }
    throw error;
  }
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new AppError('Reference time is invalid', 400, 'INVALID_REFERENCE_TIME');
  }

  const filter = {
    storeId: validatedStoreId,
    phoneNormalized: normalizedPhone,
    createdAt: {
      $gte: new Date(now.getTime() - windowHours * 60 * 60 * 1000),
      $lte: now,
    },
    ...(candidateOrderId ? { _id: { $ne: candidateOrderId } } : {}),
  };
  const candidates = await loadRecentOrders({ filter, session });
  const candidateAddress = normalizeAddress(shippingAddress);
  const candidateItems = itemSignature(items);
  const excludedCandidateId = candidateOrderId?.toString();

  for (const order of candidates) {
    if (excludedCandidateId && order._id?.toString() === excludedCandidateId) continue;
    const sameAddress =
      candidateAddress !== '' && candidateAddress === normalizeAddress(order.shippingAddress);
    const sameItems = candidateItems !== '' && candidateItems === itemSignature(order.items);
    if (!sameAddress && !sameItems) continue;

    return {
      isDuplicate: true,
      duplicateOfOrderId: order._id,
      matchType: sameAddress && sameItems ? 'ADDRESS_AND_ITEMS' : sameAddress ? 'ADDRESS' : 'ITEMS',
    };
  }

  return {
    isDuplicate: false,
    duplicateOfOrderId: null,
    matchType: null,
  };
}
