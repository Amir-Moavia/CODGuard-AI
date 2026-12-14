import mongoose from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import { Order } from '../models/Order.js';
import { normalizePakistaniPhoneNumber } from '../utils/phoneNormalizer.js';
import { DEFAULT_DUPLICATE_WINDOW_HOURS } from './duplicateDetector.js';
import { DEFAULT_VELOCITY_ORDER_THRESHOLD } from './riskEngine.js';

export const VELOCITY_ORDER_THRESHOLD = DEFAULT_VELOCITY_ORDER_THRESHOLD;
const MAX_PREVIOUS_ORDERS_NEEDED = VELOCITY_ORDER_THRESHOLD - 1;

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

export async function detectOrderVelocity({
  storeId,
  phoneNormalized,
  windowHours = DEFAULT_DUPLICATE_WINDOW_HOURS,
  candidateOrderId,
  now = new Date(),
  session,
} = {}) {
  const validatedStoreId = validateStoreId(storeId);
  if (typeof windowHours !== 'number' || !Number.isFinite(windowHours) || windowHours <= 0) {
    throw new AppError('Velocity window must be a positive number', 400, 'INVALID_VELOCITY_WINDOW');
  }
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new AppError('Reference time is invalid', 400, 'INVALID_REFERENCE_TIME');
  }

  let normalizedPhone;
  try {
    normalizedPhone = normalizePakistaniPhoneNumber(phoneNormalized);
  } catch (error) {
    if (error instanceof TypeError) {
      throw new AppError('Phone number is invalid', 400, 'INVALID_PHONE_NUMBER');
    }
    throw error;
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
  let query = Order.find(filter)
    .select('_id')
    .sort({ createdAt: -1, _id: -1 })
    .limit(MAX_PREVIOUS_ORDERS_NEEDED);
  if (session) query = query.session(session);

  const previousOrders = await query.lean();
  const ordersIncludingCandidate = Math.min(
    VELOCITY_ORDER_THRESHOLD,
    previousOrders.length + 1
  );

  return {
    ordersIncludingCandidate,
    isVelocitySpike: ordersIncludingCandidate >= VELOCITY_ORDER_THRESHOLD,
  };
}
