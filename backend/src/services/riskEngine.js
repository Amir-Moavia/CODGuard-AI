import { validateAddressCompleteness } from '../utils/addressValidator.js';
import { normalizePakistaniPhoneNumber } from '../utils/phoneNormalizer.js';

export const DEFAULT_HIGH_VALUE_THRESHOLD_PKR = 15000;
export const DEFAULT_VELOCITY_ORDER_THRESHOLD = 3;
export const MAX_RISK_SCORE = 100;
export const RISK_LEVEL_THRESHOLDS = Object.freeze({
  MEDIUM: 35,
  HIGH: 70,
});

const RISK_RULES = {
  invalidPhone: {
    code: 'INVALID_PHONE',
    points: 40,
    message: 'Phone number is invalid or non-Pakistani.',
  },
  incompleteAddress: {
    code: 'INCOMPLETE_ADDRESS',
    points: 25,
    message: 'Delivery address is incomplete.',
  },
  highValue: {
    code: 'HIGH_VALUE_COD',
    points: 20,
    message: 'COD amount meets or exceeds the store high-value threshold.',
  },
  duplicate: {
    code: 'DUPLICATE_ORDER',
    points: 35,
    message: 'A similar recent order exists for this phone number.',
  },
  historicalRto: {
    code: 'CUSTOMER_RTO_HISTORY',
    points: 30,
    message: 'Customer has at least one historical return-to-origin order.',
  },
};

function isValidNonNegativeNumber(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new TypeError(`${name} must be a non-negative finite number`);
  }
}

function isAddressComplete(address) {
  if (address === null || typeof address !== 'object' || Array.isArray(address)) {
    return false;
  }

  try {
    return validateAddressCompleteness(address).isComplete;
  } catch (error) {
    if (error instanceof TypeError) {
      return false;
    }
    throw error;
  }
}

export function classifyRiskLevel(score) {
  if (!Number.isSafeInteger(score) || score < 0 || score > MAX_RISK_SCORE) {
    throw new TypeError(`score must be an integer between 0 and ${MAX_RISK_SCORE}`);
  }
  return score >= RISK_LEVEL_THRESHOLDS.HIGH
    ? 'HIGH'
    : score >= RISK_LEVEL_THRESHOLDS.MEDIUM
      ? 'MEDIUM'
      : 'LOW';
}

function recommendMerchantAction(level, reasons) {
  if (level === 'HIGH') {
    return 'Pause dispatch and manually verify the order details with the customer.';
  }
  if (level === 'MEDIUM') {
    return 'Review the flagged details and confirm the order before dispatch.';
  }
  return reasons.length
    ? 'Complete standard verification and check the flagged detail before dispatch.'
    : 'Proceed with standard verification; no elevated risk signals were detected.';
}

export function assessOrderRisk({
  phone,
  shippingAddress,
  totalAmountPKR,
  highValueThresholdPKR = DEFAULT_HIGH_VALUE_THRESHOLD_PKR,
  customerRtoCount = 0,
  duplicateDetection = {},
  recentOrderCount = 1,
  velocityOrderThreshold = DEFAULT_VELOCITY_ORDER_THRESHOLD,
} = {}) {
  isValidNonNegativeNumber(totalAmountPKR, 'totalAmountPKR');
  isValidNonNegativeNumber(highValueThresholdPKR, 'highValueThresholdPKR');

  if (!Number.isSafeInteger(customerRtoCount) || customerRtoCount < 0) {
    throw new TypeError('customerRtoCount must be a non-negative safe integer');
  }
  if (!Number.isSafeInteger(recentOrderCount) || recentOrderCount < 1) {
    throw new TypeError(
      'recentOrderCount must be a positive safe integer including the candidate'
    );
  }
  if (!Number.isSafeInteger(velocityOrderThreshold) || velocityOrderThreshold < 2) {
    throw new TypeError('velocityOrderThreshold must be an integer of at least 2');
  }
  if (!duplicateDetection || typeof duplicateDetection !== 'object') {
    throw new TypeError('duplicateDetection must be an object');
  }

  let phoneIsValid = true;
  try {
    normalizePakistaniPhoneNumber(phone);
  } catch (error) {
    if (!(error instanceof TypeError)) {
      throw error;
    }
    phoneIsValid = false;
  }

  const isDuplicate = duplicateDetection.isDuplicate === true;
  const duplicateOfOrderId = isDuplicate
    ? duplicateDetection.duplicateOfOrderId ?? null
    : null;
  const reasons = [];
  const addReason = (rule) => reasons.push({ ...rule });

  if (!phoneIsValid) addReason(RISK_RULES.invalidPhone);
  if (!isAddressComplete(shippingAddress)) addReason(RISK_RULES.incompleteAddress);
  if (totalAmountPKR >= highValueThresholdPKR) addReason(RISK_RULES.highValue);
  if (isDuplicate) addReason(RISK_RULES.duplicate);
  // A direct duplicate is the stronger signal for the same recent-order window.
  if (!isDuplicate && recentOrderCount >= velocityOrderThreshold) {
    addReason({
      code: 'ORDER_VELOCITY',
      points: 25,
      message: `At least ${velocityOrderThreshold} orders from this phone fall within the configured time window and no direct duplicate was matched.`,
    });
  }
  if (customerRtoCount >= 1) addReason(RISK_RULES.historicalRto);

  const score = Math.min(
    MAX_RISK_SCORE,
    reasons.reduce((total, { points }) => total + points, 0)
  );
  const level = classifyRiskLevel(score);

  return {
    score,
    level,
    reasons,
    recommendedAction: recommendMerchantAction(level, reasons),
    isDuplicate,
    duplicateOfOrderId,
  };
}
