import { describe, expect, it } from 'vitest';
import {
  assessOrderRisk,
  classifyRiskLevel,
  DEFAULT_HIGH_VALUE_THRESHOLD_PKR,
  RISK_LEVEL_THRESHOLDS,
} from '../src/services/riskEngine.js';

const validInput = {
  phone: '03001234567',
  shippingAddress: { raw: 'House 14, Street 6, Lahore' },
  totalAmountPKR: 1200,
  customerRtoCount: 0,
  duplicateDetection: { isDuplicate: false, duplicateOfOrderId: null },
  recentOrderCount: 1,
};

describe('assessOrderRisk', () => {
  it('returns a zero-score low-risk assessment when no rule applies', () => {
    expect(assessOrderRisk(validInput)).toEqual({
      score: 0,
      level: 'LOW',
      reasons: [],
      recommendedAction: 'Proceed with standard verification; no elevated risk signals were detected.',
      isDuplicate: false,
      duplicateOfOrderId: null,
    });
  });

  it.each([
    [
      'invalid or non-Pakistani phone',
      { phone: '+12025550123' },
      'INVALID_PHONE',
      40,
      'Phone number is invalid or non-Pakistani.',
    ],
    [
      'incomplete address',
      { shippingAddress: { raw: 'Karachi' } },
      'INCOMPLETE_ADDRESS',
      25,
      'Delivery address is incomplete.',
    ],
    [
      'high-value order at the configured threshold',
      { totalAmountPKR: 15000 },
      'HIGH_VALUE_COD',
      20,
      'COD amount meets or exceeds the store high-value threshold.',
    ],
    [
      'duplicate order',
      {
        duplicateDetection: {
          isDuplicate: true,
          duplicateOfOrderId: 'previous-order-id',
        },
      },
      'DUPLICATE_ORDER',
      35,
      'A similar recent order exists for this phone number.',
    ],
    [
      'velocity threshold including the candidate',
      { recentOrderCount: 3 },
      'ORDER_VELOCITY',
      25,
      'At least 3 orders from this phone fall within the configured time window and no direct duplicate was matched.',
    ],
    [
      'historical RTO',
      { customerRtoCount: 1 },
      'CUSTOMER_RTO_HISTORY',
      30,
      'Customer has at least one historical return-to-origin order.',
    ],
  ])('adds the documented points for %s', (_label, overrides, code, points, message) => {
    const assessment = assessOrderRisk({ ...validInput, ...overrides });

    expect(assessment.score).toBe(points);
    expect(assessment.reasons).toEqual([
      expect.objectContaining({ code, points, message }),
    ]);
  });

  it('uses the documented default high-value threshold', () => {
    expect(DEFAULT_HIGH_VALUE_THRESHOLD_PKR).toBe(15000);
    expect(assessOrderRisk({ ...validInput, totalAmountPKR: 14999 }).score).toBe(0);
    expect(assessOrderRisk({ ...validInput, totalAmountPKR: 15000 }).score).toBe(20);
  });

  it('uses a supplied store threshold', () => {
    expect(
      assessOrderRisk({
        ...validInput,
        totalAmountPKR: 10000,
        highValueThresholdPKR: 10000,
      }).reasons
    ).toContainEqual(
      expect.objectContaining({ code: 'HIGH_VALUE_COD', points: 20 })
    );
  });

  it('treats missing phone and address information as explicit factors and stays deterministic', () => {
    const assessment = assessOrderRisk({
      ...validInput,
      phone: '',
      shippingAddress: undefined,
    });

    expect(assessment.reasons).toEqual([
      expect.objectContaining({ code: 'INVALID_PHONE', points: 40 }),
      expect.objectContaining({ code: 'INCOMPLETE_ADDRESS', points: 25 }),
    ]);
    expect(assessOrderRisk({
      ...validInput,
      phone: '',
      shippingAddress: undefined,
    })).toEqual(assessment);
  });

  it('adds all applicable reasons and caps the score at 100', () => {
    const assessment = assessOrderRisk({
      ...validInput,
      phone: 'not-a-phone',
      shippingAddress: { raw: 'Short' },
      totalAmountPKR: 20000,
      duplicateDetection: { isDuplicate: true, duplicateOfOrderId: 'previous-order-id' },
      recentOrderCount: 3,
      customerRtoCount: 1,
    });

    expect(assessment.score).toBe(100);
    expect(assessment.level).toBe('HIGH');
    expect(assessment.reasons.map(({ code }) => code)).toEqual([
      'INVALID_PHONE',
      'INCOMPLETE_ADDRESS',
      'HIGH_VALUE_COD',
      'DUPLICATE_ORDER',
      'CUSTOMER_RTO_HISTORY',
    ]);
    expect(assessment.reasons.reduce((sum, { points }) => sum + points, 0)).toBe(150);
    expect(assessment.recommendedAction).toBe(
      'Pause dispatch and manually verify the order details with the customer.'
    );
  });

  it('does not count the same recent order as both a duplicate and a velocity signal', () => {
    const assessment = assessOrderRisk({
      ...validInput,
      duplicateDetection: { isDuplicate: true, duplicateOfOrderId: 'prior-id' },
      recentOrderCount: 3,
    });

    expect(assessment.reasons.map(({ code }) => code)).toEqual(['DUPLICATE_ORDER']);
    expect(assessment.score).toBe(35);
  });

  it('returns a review recommendation for medium risk and uses explicit bands', () => {
    expect(RISK_LEVEL_THRESHOLDS).toEqual({ MEDIUM: 35, HIGH: 70 });
    expect(assessOrderRisk({ ...validInput, customerRtoCount: 1 })).toMatchObject({
      score: 30,
      level: 'LOW',
      recommendedAction: 'Complete standard verification and check the flagged detail before dispatch.',
    });
    expect(assessOrderRisk({
      ...validInput,
      customerRtoCount: 1,
      recentOrderCount: 3,
    })).toMatchObject({
      score: 55,
      level: 'MEDIUM',
      recommendedAction: 'Review the flagged details and confirm the order before dispatch.',
    });
  });

  it('preserves the matching order reference and reports duplicate state', () => {
    expect(
      assessOrderRisk({
        ...validInput,
        duplicateDetection: { isDuplicate: true, duplicateOfOrderId: 'prior-id' },
      })
    ).toMatchObject({
      isDuplicate: true,
      duplicateOfOrderId: 'prior-id',
    });
  });

  it.each([
    [0, 'LOW'],
    [34, 'LOW'],
    [35, 'MEDIUM'],
    [69, 'MEDIUM'],
    [70, 'HIGH'],
    [100, 'HIGH'],
  ])('classifies score %i as %s', (score, expectedLevel) => {
    expect(classifyRiskLevel(score)).toBe(expectedLevel);
  });

  it('rejects invalid monetary and history inputs', () => {
    expect(() => assessOrderRisk({ ...validInput, totalAmountPKR: -1 })).toThrow(TypeError);
    expect(() => assessOrderRisk({ ...validInput, highValueThresholdPKR: Number.NaN })).toThrow(
      TypeError
    );
    expect(() => assessOrderRisk({ ...validInput, customerRtoCount: -1 })).toThrow(TypeError);
    expect(() => assessOrderRisk({ ...validInput, recentOrderCount: 0 })).toThrow(TypeError);
    expect(() => assessOrderRisk({ ...validInput, velocityOrderThreshold: 1 })).toThrow(TypeError);
  });
});
