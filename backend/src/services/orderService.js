import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { z } from 'zod';
import { env, isLocalDemoMongoUri } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';
import { Customer } from '../models/Customer.js';
import { Order } from '../models/Order.js';
import { Store } from '../models/Store.js';
import { findDuplicateOrder, DEFAULT_DUPLICATE_WINDOW_HOURS } from './duplicateDetector.js';
import { assessOrderRisk, DEFAULT_HIGH_VALUE_THRESHOLD_PKR } from './riskEngine.js';
import { detectOrderVelocity } from './velocityDetector.js';
import { validateAddressCompleteness } from '../utils/addressValidator.js';
import { normalizePakistaniPhoneNumber } from '../utils/phoneNormalizer.js';

export const DEFAULT_ORDER_PAGE = 1;
export const DEFAULT_ORDER_LIMIT = 20;
export const MAX_ORDER_LIMIT = 100;
const ORDER_STATUS_VALUES = Order.schema.path('verificationStatus').enumValues;
const RISK_LEVEL_VALUES = Order.schema.path('riskAssessment.level').enumValues;
const ORDER_ID_PATTERN = /^[a-f\d]{24}$/i;
const DEMO_SEED_SOURCE = 'DEMO_SEED';
const DEMO_SEED_AUDIT_ACTION = 'DEMO_ORDER_SEEDED';
const SYNTHETIC_TEST_PHONE_TOKEN = 'CODGUARD_DEV_TEST_PHONE';

const DEMO_ORDER_TEMPLATES = [
  {
    externalOrderId: 'CODGUARD-DEMO-001',
    customerName: 'Demo Customer 01',
    phone: '03000000001',
    shippingAddress: 'House 12, Street 4, Gulberg III, Lahore',
    items: [{ name: 'Demo Cotton Kurta', sku: 'DEMO-KURTA-01', quantity: 1, pricePKR: 3200 }],
    totalAmountPKR: 3200,
    desiredStatus: 'CONFIRMED',
    rtoCount: 0,
    createdDaysAgo: 1,
  },
  {
    externalOrderId: 'CODGUARD-DEMO-002',
    customerName: 'Demo Customer 02',
    phone: '03110000002',
    shippingAddress: 'Flat 7B, Block 5, Clifton, Karachi',
    items: [{ name: 'Demo Leather Wallet', sku: 'DEMO-WALLET-02', quantity: 1, pricePKR: 2400 }],
    totalAmountPKR: 2400,
    desiredStatus: 'CONFIRMED',
    rtoCount: 0,
    createdDaysAgo: 2,
  },
  {
    externalOrderId: 'CODGUARD-DEMO-003',
    customerName: 'Demo Customer 03',
    phone: '03220000011',
    shippingAddress: 'House 28, Street 9, G-11, Islamabad',
    items: [{ name: 'Demo Running Shoes', sku: 'DEMO-SHOES-03', quantity: 1, pricePKR: 6800 }],
    totalAmountPKR: 6800,
    desiredStatus: 'PENDING_VERIFICATION',
    rtoCount: 0,
    createdDaysAgo: 0,
  },
  {
    externalOrderId: 'CODGUARD-DEMO-004',
    customerName: 'Demo Customer 04',
    phone: '03330000004',
    shippingAddress: 'Karachi',
    items: [{ name: 'Demo Silk Dupatta', sku: 'DEMO-DUPATTA-04', quantity: 1, pricePKR: 11500 }],
    totalAmountPKR: 11500,
    desiredStatus: 'CLARIFICATION_NEEDED',
    rtoCount: 0,
    createdDaysAgo: 4,
  },
  {
    externalOrderId: 'CODGUARD-DEMO-005',
    customerName: 'Demo Customer 05',
    phone: '03440000005',
    shippingAddress: 'Apartment 5, DHA Phase 6, Lahore',
    items: [{ name: 'Demo Premium Jacket', sku: 'DEMO-JACKET-05', quantity: 2, pricePKR: 22000 }],
    totalAmountPKR: 22000,
    desiredStatus: 'NEEDS_HUMAN_REVIEW',
    rtoCount: 0,
    createdDaysAgo: 5,
  },
  {
    externalOrderId: 'CODGUARD-DEMO-006',
    customerName: 'Demo Customer 06',
    phone: '03550000006',
    shippingAddress: 'House 91, Satellite Town, Rawalpindi',
    items: [{ name: 'Demo Smart Watch', sku: 'DEMO-WATCH-06', quantity: 1, pricePKR: 18500 }],
    totalAmountPKR: 18500,
    desiredStatus: 'RTO',
    rtoCount: 1,
    createdDaysAgo: 0,
  },
  {
    externalOrderId: 'CODGUARD-DEMO-007',
    customerName: 'Demo Customer 07',
    phone: '03550000006',
    shippingAddress: 'Shop 3, Main Bazaar, Faisalabad',
    items: [{ name: 'Demo Sports Shoes', sku: 'DEMO-SHOES-07', quantity: 1, pricePKR: 7900 }],
    totalAmountPKR: 7900,
    desiredStatus: 'AWAITING_REPLY',
    rtoCount: 0,
    createdDaysAgo: 0,
  },
  {
    externalOrderId: 'CODGUARD-DEMO-008',
    customerName: 'Demo Customer 08',
    phone: '03770000008',
    shippingAddress: 'Near Clock Tower, Saddar, Peshawar',
    items: [{ name: 'Demo Winter Cap', sku: 'DEMO-CAP-08', quantity: 3, pricePKR: 2100 }],
    totalAmountPKR: 2100,
    desiredStatus: 'CANCELLED',
    rtoCount: 0,
    createdDaysAgo: 8,
  },
  {
    externalOrderId: 'CODGUARD-DEMO-009',
    customerName: 'Demo Customer 09',
    phone: '03220000011',
    shippingAddress: 'House 44, Johar Town, Lahore',
    items: [{ name: 'Demo Lawn Shirt', sku: 'DEMO-SHIRT-09', quantity: 1, pricePKR: 4500 }],
    totalAmountPKR: 4500,
    desiredStatus: 'CONFIRMED',
    rtoCount: 0,
    createdDaysAgo: 0,
  },
  {
    externalOrderId: 'CODGUARD-DEMO-010',
    customerName: 'Demo Customer 10',
    phone: '03110000010',
    shippingAddress: 'Flat 12, PECHS, Karachi',
    items: [{ name: 'Demo Handbag', sku: 'DEMO-BAG-10', quantity: 1, pricePKR: 9500 }],
    totalAmountPKR: 9500,
    desiredStatus: 'UNREACHABLE',
    rtoCount: 0,
    createdDaysAgo: 10,
  },
  {
    externalOrderId: 'CODGUARD-DEMO-011',
    customerName: 'Demo Customer 11',
    phone: '03220000011',
    shippingAddress: 'House 8, E-11, Islamabad',
    items: [{ name: 'Demo Sunglasses', sku: 'DEMO-SUN-11', quantity: 1, pricePKR: 5500 }],
    totalAmountPKR: 5500,
    desiredStatus: 'CONFIRMED',
    rtoCount: 0,
    createdDaysAgo: 0,
  },
  {
    externalOrderId: 'CODGUARD-DEMO-012',
    customerName: 'Demo Customer 12',
    phone: '03550000006',
    shippingAddress: 'Street 2, Model Town, Gujranwala',
    items: [{ name: 'Demo Eid Collection', sku: 'DEMO-EID-12', quantity: 1, pricePKR: 26000 }],
    totalAmountPKR: 26000,
    desiredStatus: 'NEEDS_HUMAN_REVIEW',
    rtoCount: 1,
    createdDaysAgo: 0,
  },
];
const DEMO_ORDER_COUNT = DEMO_ORDER_TEMPLATES.length;

const orderItemSchema = z
  .object({
    name: z.string().trim().min(1),
    sku: z.string().trim().optional(),
    quantity: z.number().int().positive(),
    pricePKR: z.number().finite().min(0),
  })
  .strict();

const positiveSafeIntegerQuerySchema = z
  .union([
    z.string().regex(/^[1-9]\d*$/).transform(Number),
    z.number().int().positive(),
  ])
  .refine(Number.isSafeInteger, 'Value must be a positive safe integer');

export const createOrderBodySchema = z
  .object({
    externalOrderId: z.string().trim().min(1),
    customerName: z.string().trim().min(1),
    phone: z.string().min(1),
    shippingAddress: z.string().refine((value) => value.trim().length > 0, {
      message: 'Shipping address is required',
    }),
    items: z.array(orderItemSchema),
    totalAmountPKR: z.number().finite().min(0),
  })
  .strict();

export const seedDemoOrdersBodySchema = z.object({}).strict().default({});

export const orderListQuerySchema = z
  .object({
    status: z.enum(ORDER_STATUS_VALUES).optional(),
    riskLevel: z.enum(RISK_LEVEL_VALUES).optional(),
    search: z.string().trim().min(1).max(100).optional(),
    page: positiveSafeIntegerQuerySchema.default(DEFAULT_ORDER_PAGE),
    limit: positiveSafeIntegerQuerySchema
      .refine((value) => value <= MAX_ORDER_LIMIT, {
        message: `limit must not exceed ${MAX_ORDER_LIMIT}`,
      })
      .default(DEFAULT_ORDER_LIMIT),
  })
  .strict();

export const orderIdParamsSchema = z
  .object({
    orderId: z.string().regex(ORDER_ID_PATTERN, 'orderId must be a valid ID'),
  })
  .strict();

export const updateOrderStatusBodySchema = z
  .object({
    status: z.enum(ORDER_STATUS_VALUES),
  })
  .strict();

export const bulkOrderStatusBodySchema = z
  .object({
    orderIds: z.array(z.string().regex(ORDER_ID_PATTERN)).min(1).max(100),
    status: z.enum(ORDER_STATUS_VALUES),
  })
  .strict();

function validateStoreId(storeId) {
  if (storeId === undefined || storeId === null || storeId === '') {
    throw new AppError('Store not found for authenticated user', 404, 'STORE_NOT_FOUND');
  }

  if (
    !(storeId instanceof mongoose.Types.ObjectId) &&
    !(typeof storeId === 'string' && /^[a-f\d]{24}$/i.test(storeId))
  ) {
    throw new AppError('Authenticated store ID is invalid', 400, 'INVALID_STORE_ID');
  }

  return storeId instanceof mongoose.Types.ObjectId
    ? storeId
    : new mongoose.Types.ObjectId(storeId);
}

function validateOrderData(orderData) {
  const result = createOrderBodySchema.safeParse(orderData);
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
    throw new AppError('Order data validation failed', 400, 'VALIDATION_ERROR', details);
  }
  return result.data;
}

function validateInput(schema, input, message, code) {
  const result = schema.safeParse(input);
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
    throw new AppError(message, 400, code, details);
  }
  return result.data;
}

function validateOrderId(orderId) {
  if (typeof orderId !== 'string' || !ORDER_ID_PATTERN.test(orderId)) {
    throw new AppError('Order ID is invalid', 400, 'INVALID_ORDER_ID');
  }
  return new mongoose.Types.ObjectId(orderId);
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function createOrder({
  storeId,
  orderData,
  source = 'API',
  demoMetadata = null,
} = {}) {
  const validatedStoreId = validateStoreId(storeId);
  const data = validateOrderData(orderData);
  if (source !== 'API' && source !== DEMO_SEED_SOURCE) {
    throw new AppError('Order source is invalid', 400, 'INVALID_ORDER_SOURCE');
  }

  const isSyntheticTestPhone = data.phone === SYNTHETIC_TEST_PHONE_TOKEN;
  let phoneNormalized;
  if (isSyntheticTestPhone) {
    if (env.NODE_ENV !== 'development' || env.ALLOW_SYNTHETIC_TEST_PHONE !== 'true') {
      throw new AppError('Invalid Pakistani mobile phone number', 400, 'INVALID_PHONE_NUMBER');
    }
    phoneNormalized = `DEVTEST:${randomUUID()}`;
  } else {
    try {
      phoneNormalized = normalizePakistaniPhoneNumber(data.phone);
    } catch (error) {
      if (error instanceof TypeError) {
        throw new AppError('Invalid Pakistani mobile phone number', 400, 'INVALID_PHONE_NUMBER');
      }
      throw error;
    }
  }

  const addressCompleteness = validateAddressCompleteness({
    raw: data.shippingAddress,
  });
  const now = new Date();
  const shippingAddress = {
    raw: data.shippingAddress,
    city: '',
    area: '',
    streetOrLandmark: '',
    isComplete: addressCompleteness.isComplete,
    missingFields: addressCompleteness.missingFields,
  };

  const session = await mongoose.startSession();
  let createdOrder;

  try {
    await session.withTransaction(async () => {
      const store = await Store.findById(validatedStoreId)
        .select('settings')
        .session(session)
        .lean();
      if (!store) {
        throw new AppError('Store not found for authenticated user', 404, 'STORE_NOT_FOUND');
      }

      const highValueThresholdPKR =
        store.settings?.highValueThresholdPKR ?? DEFAULT_HIGH_VALUE_THRESHOLD_PKR;
      const duplicateWindowHours =
        store.settings?.duplicateWindowHours ?? DEFAULT_DUPLICATE_WINDOW_HOURS;
      const customer = await Customer.findOneAndUpdate(
        { storeId: validatedStoreId, phoneNormalized },
        {
          ...(source === 'API' ? { $set: { name: data.customerName } } : {}),
          ...(source === DEMO_SEED_SOURCE && demoMetadata?.rtoCount
            ? { $set: { rtoCount: demoMetadata.rtoCount } }
            : {}),
          $setOnInsert: {
            storeId: validatedStoreId,
            phoneNormalized,
            ...(source === DEMO_SEED_SOURCE ? { name: data.customerName } : {}),
          },
          $inc: { totalOrders: 1 },
          $currentDate: { lastOrderAt: true },
        },
        {
          new: true,
          upsert: true,
          runValidators: true,
          setDefaultsOnInsert: true,
          session,
        }
      );
      const duplicateDetection = isSyntheticTestPhone
        ? { isDuplicate: false, duplicateOfOrderId: null, matchType: null }
        : await findDuplicateOrder({
            storeId: validatedStoreId,
            phoneNormalized,
            shippingAddress,
            items: data.items,
            duplicateWindowHours,
            now,
            session,
          });
      const velocity = isSyntheticTestPhone
        ? { ordersIncludingCandidate: 1, isVelocitySpike: false }
        : await detectOrderVelocity({
            storeId: validatedStoreId,
            phoneNormalized,
            windowHours: duplicateWindowHours,
            now,
            session,
          });
      const riskAssessment = assessOrderRisk({
        phone: data.phone,
        shippingAddress,
        totalAmountPKR: data.totalAmountPKR,
        highValueThresholdPKR,
        customerRtoCount: Math.max(
          0,
          (customer.rtoCount ?? 0) -
            (source === DEMO_SEED_SOURCE && demoMetadata?.desiredStatus === 'RTO' ? 1 : 0)
        ),
        duplicateDetection,
        recentOrderCount: velocity.ordersIncludingCandidate,
      });

      const [order] = await Order.create(
        [
          {
            storeId: validatedStoreId,
            customerId: customer._id,
            externalOrderId: data.externalOrderId,
            customerName: data.customerName,
            phoneRaw: data.phone,
            phoneNormalized,
            shippingAddress,
            items: data.items,
            totalAmountPKR: data.totalAmountPKR,
            riskAssessment,
            verificationStatus:
              source === DEMO_SEED_SOURCE
                ? (demoMetadata?.desiredStatus || 'PENDING_VERIFICATION')
                : 'PENDING_VERIFICATION',
            ...(source === DEMO_SEED_SOURCE && demoMetadata?.desiredStatus === 'RTO'
              ? { rtoCountedAt: now }
              : {}),
            ...(source === DEMO_SEED_SOURCE && Number.isInteger(demoMetadata?.createdDaysAgo)
              ? {
                  createdAt: new Date(now.getTime() - demoMetadata.createdDaysAgo * 24 * 60 * 60 * 1000),
                  updatedAt: new Date(now.getTime() - demoMetadata.createdDaysAgo * 24 * 60 * 60 * 1000),
                }
              : {}),
            auditLog: [
              {
                action: source === DEMO_SEED_SOURCE ? DEMO_SEED_AUDIT_ACTION : 'ORDER_CREATED',
                actor: source === DEMO_SEED_SOURCE ? 'SYSTEM' : 'MERCHANT',
                note:
                  source === DEMO_SEED_SOURCE
                    ? 'CODGuard demo order seeded'
                    : 'Order created via API',
                timestamp: now,
              },
              ...(source === DEMO_SEED_SOURCE && demoMetadata?.desiredStatus !== 'PENDING_VERIFICATION'
                ? [{
                    action: 'DEMO_STATUS_SET',
                    actor: 'SYSTEM',
                    note: `Demonstration status set to ${demoMetadata.desiredStatus}`,
                    timestamp: now,
                  }]
                : []),
            ],
          },
        ],
        { session }
      );
      createdOrder = order;
    });
  } finally {
    await session.endSession();
  }

  return createdOrder;
}

export async function seedDemoOrders({ storeId } = {}) {
  if (
    env.DEMO_MODE !== 'true' ||
    env.NODE_ENV === 'production' ||
    !isLocalDemoMongoUri(env.MONGO_URI)
  ) {
    throw new AppError(
      'Demo order seeding requires demo mode and the isolated local codguard_demo database',
      403,
      'DEMO_DATABASE_NOT_ISOLATED'
    );
  }

  const validatedStoreId = validateStoreId(storeId);
  const store = await Store.findById(validatedStoreId).select('isDemo').lean();
  if (!store?.isDemo) {
    throw new AppError(
      'Demo orders can only be seeded into the isolated demo store',
      403,
      'DEMO_STORE_NOT_ISOLATED'
    );
  }

  const seeds = DEMO_ORDER_TEMPLATES.map((orderData) => ({
    orderData,
    phoneNormalized: normalizePakistaniPhoneNumber(orderData.phone),
  }));
  const externalOrderIds = seeds.map(({ orderData }) => orderData.externalOrderId);
  const normalizedPhones = seeds.map(({ phoneNormalized }) => phoneNormalized);
  const [existingOrders, existingCustomers] = await Promise.all([
    Order.find({
      storeId: validatedStoreId,
      externalOrderId: { $in: externalOrderIds },
    })
      .select('externalOrderId phoneNormalized verificationStatus rtoCountedAt auditLog')
      .lean(),
    Customer.find({
      storeId: validatedStoreId,
      phoneNormalized: { $in: normalizedPhones },
    })
      .select('phoneNormalized')
      .lean(),
  ]);
  const ordersByExternalId = new Map(
    existingOrders.map((order) => [order.externalOrderId, order])
  );
  const existingPhoneNumbers = new Set(
    existingCustomers.map(({ phoneNormalized }) => phoneNormalized)
  );
  const existingDemoPhoneNumbers = new Set(
    existingOrders
      .filter((order) => order.auditLog?.some(({ action }) => action === DEMO_SEED_AUDIT_ACTION))
      .map(({ phoneNormalized }) => phoneNormalized)
  );

  let createdCount = 0;
  let alreadyPresentCount = 0;
  let skippedCount = 0;
  const createdOrders = [];

  for (const seed of seeds) {
    const existingOrder = ordersByExternalId.get(seed.orderData.externalOrderId);
    if (existingOrder) {
      if (existingOrder.auditLog?.some(({ action }) => action === DEMO_SEED_AUDIT_ACTION)) {
        alreadyPresentCount += 1;
        if (existingOrder.verificationStatus !== seed.orderData.desiredStatus) {
          await Order.updateOne(
            { _id: existingOrder._id, storeId: validatedStoreId },
            {
              $set: {
                verificationStatus: seed.orderData.desiredStatus,
                ...(seed.orderData.desiredStatus === 'RTO'
                  ? { rtoCountedAt: existingOrder.rtoCountedAt || new Date() }
                  : {}),
              },
              $push: {
                auditLog: {
                  action: 'DEMO_STATUS_RESET',
                  actor: 'SYSTEM',
                  note: `Demonstration status reset to ${seed.orderData.desiredStatus}`,
                  timestamp: new Date(),
                },
              },
            }
          );
        }
      } else {
        skippedCount += 1;
      }
      continue;
    }

    if (
      existingPhoneNumbers.has(seed.phoneNormalized) &&
      !existingDemoPhoneNumbers.has(seed.phoneNormalized)
    ) {
      skippedCount += 1;
      continue;
    }

    try {
      const { desiredStatus, rtoCount, createdDaysAgo, ...orderData } = seed.orderData;
      const order = await createOrder({
        storeId: validatedStoreId,
        orderData,
        source: DEMO_SEED_SOURCE,
        demoMetadata: {
          desiredStatus,
          rtoCount,
          createdDaysAgo,
        },
      });
      createdCount += 1;
      createdOrders.push({
        id: order._id,
        externalOrderId: order.externalOrderId,
        status: order.verificationStatus,
      });
    } catch (error) {
      if (error?.code !== 11000) {
        throw error;
      }

      const conflictingOrder = await Order.findOne({
        storeId: validatedStoreId,
        externalOrderId: seed.orderData.externalOrderId,
      })
        .select('auditLog')
        .lean();
      if (!conflictingOrder) {
        throw error;
      }

      if (conflictingOrder.auditLog?.some(({ action }) => action === DEMO_SEED_AUDIT_ACTION)) {
        alreadyPresentCount += 1;
      } else {
        skippedCount += 1;
      }
    }
  }

  return {
    requestedCount: DEMO_ORDER_COUNT,
    createdCount,
    alreadyPresentCount,
    skippedCount,
    orders: createdOrders,
  };
}

export async function bulkUpdateOrderStatus({ storeId, orderIds, status, actor } = {}) {
  const validatedStoreId = validateStoreId(storeId);
  const parsed = bulkOrderStatusBodySchema.safeParse({ orderIds, status });
  if (!parsed.success) {
    throw new AppError('Bulk order update is invalid', 400, 'INVALID_BULK_ORDER_UPDATE');
  }

  const results = [];
  for (const orderId of parsed.data.orderIds) {
    try {
      const order = await updateOrderStatus({
        storeId: validatedStoreId,
        orderId,
        status: parsed.data.status,
        actor,
      });
      results.push({ orderId, status: order.verificationStatus, updated: true });
    } catch (error) {
      results.push({
        orderId,
        updated: false,
        code: error?.code || 'ORDER_UPDATE_FAILED',
      });
    }
  }
  return {
    requestedCount: results.length,
    updatedCount: results.filter((result) => result.updated).length,
    results,
  };
}

export async function runFollowUpCycle({ storeId } = {}) {
  const validatedStoreId = validateStoreId(storeId);
  const store = await Store.findById(validatedStoreId).select('settings').lean();
  const intervalMinutes = store?.settings?.followUpIntervalMinutes ?? 30;
  const maxFollowUps = store?.settings?.maxFollowUps ?? 2;
  const now = new Date();
  const dueOrders = await Order.find({
    storeId: validatedStoreId,
    verificationStatus: { $in: ['PENDING_VERIFICATION', 'AWAITING_REPLY', 'CLARIFICATION_NEEDED'] },
    nextFollowUpAt: null,
    $and: [
      { $or: [{ followUpStatus: 'NOT_SCHEDULED' }, { followUpStatus: { $exists: false } }] },
      { $or: [{ followUpCount: { $lt: maxFollowUps } }, { followUpCount: { $exists: false } }] },
    ],
  })
    .select('_id followUpCount verificationStatus followUpStatus nextFollowUpAt')
    .limit(100)
    .lean();

  let scheduledCount = 0;
  for (const order of dueOrders) {
    const result = await Order.updateOne(
      {
        _id: order._id,
        storeId: validatedStoreId,
        nextFollowUpAt: null,
        verificationStatus: { $in: ['PENDING_VERIFICATION', 'AWAITING_REPLY', 'CLARIFICATION_NEEDED'] },
        $or: [{ followUpStatus: 'NOT_SCHEDULED' }, { followUpStatus: { $exists: false } }],
      },
      {
        $set: {
          followUpStatus: 'PENDING',
          nextFollowUpAt: new Date(now.getTime() + intervalMinutes * 60 * 1000),
        },
        $push: {
          auditLog: {
            action: 'FOLLOW_UP_SCHEDULED',
            actor: 'SYSTEM',
            note: 'Follow-up scheduled; outbound delivery is not configured',
            timestamp: now,
          },
        },
      }
    );
    if (result.modifiedCount === 1) scheduledCount += 1;
  }
  return {
    scheduledCount,
    deliveryStatus: 'PENDING',
    deliveryImplemented: false,
    nextRunAfterMinutes: intervalMinutes,
  };
}

export async function getDashboardSummary({ storeId } = {}) {
  const validatedStoreId = validateStoreId(storeId);
  const [statusRows, riskRows, total, recentOrders] = await Promise.all([
    Order.aggregate([
      { $match: { storeId: validatedStoreId } },
      { $group: { _id: '$verificationStatus', count: { $sum: 1 } } },
    ]),
    Order.aggregate([
      { $match: { storeId: validatedStoreId } },
      { $group: { _id: '$riskAssessment.level', count: { $sum: 1 } } },
    ]),
    Order.countDocuments({ storeId: validatedStoreId }),
    Order.find({ storeId: validatedStoreId })
      .sort({ createdAt: -1, _id: -1 })
      .limit(6)
      .lean(),
  ]);

  const statusCounts = Object.fromEntries(
    ORDER_STATUS_VALUES.map((status) => [
      status,
      statusRows.find((row) => row._id === status)?.count ?? 0,
    ])
  );
  const riskCounts = Object.fromEntries(
    RISK_LEVEL_VALUES.map((riskLevel) => [
      riskLevel,
      riskRows.find((row) => row._id === riskLevel)?.count ?? 0,
    ])
  );

  return { total, statusCounts, riskCounts, recentOrders };
}

export async function listOrders(options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new AppError('Order list options must be an object', 400, 'INVALID_ORDER_FILTERS');
  }

  const { storeId, ...filters } = options;
  const validatedStoreId = validateStoreId(storeId);
  const { status, riskLevel, search, page, limit } = validateInput(
    orderListQuerySchema,
    filters,
    'Order list filters are invalid',
    'INVALID_ORDER_FILTERS'
  );
  const skip = (page - 1) * limit;
  if (!Number.isSafeInteger(skip)) {
    throw new AppError('page is too large', 400, 'INVALID_PAGINATION');
  }

  const filter = {
    storeId: validatedStoreId,
    ...(status ? { verificationStatus: status } : {}),
    ...(riskLevel ? { 'riskAssessment.level': riskLevel } : {}),
  };

  if (search) {
    const expression = new RegExp(escapeRegex(search), 'i');
    const matchingCustomers = await Customer.find({
      storeId: validatedStoreId,
      $or: [{ name: expression }, { phoneNormalized: expression }],
    })
      .select('_id')
      .lean();
    const matchingCustomerIds = matchingCustomers.map(({ _id }) => _id);

    filter.$or = [
      { externalOrderId: expression },
      { customerName: expression },
      { phoneNormalized: expression },
      { 'shippingAddress.raw': expression },
      { 'shippingAddress.city': expression },
      { 'shippingAddress.area': expression },
      { 'shippingAddress.streetOrLandmark': expression },
      { customerId: { $in: matchingCustomerIds } },
    ];
  }

  const [orders, total] = await Promise.all([
    Order.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Order.countDocuments(filter),
  ]);
  const totalPages = Math.ceil(total / limit);

  return {
    orders,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
}

export async function getOrderById({ storeId, orderId } = {}) {
  const validatedStoreId = validateStoreId(storeId);
  const validatedOrderId = validateOrderId(orderId);
  const order = await Order.findOne({
    _id: validatedOrderId,
    storeId: validatedStoreId,
  })
    .populate({
      path: 'customerId',
      match: { storeId: validatedStoreId },
      select: 'name phoneNormalized totalOrders confirmedOrders cancelledOrders rtoCount lastOrderAt',
    })
    .lean();

  if (!order) {
    throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');
  }
  return order;
}

export async function updateOrderStatus({ storeId, orderId, status, actor } = {}) {
  const validatedStoreId = validateStoreId(storeId);
  const validatedOrderId = validateOrderId(orderId);
  const { status: validatedStatus } = validateInput(
    updateOrderStatusBodySchema,
    { status },
    'Order status is invalid',
    'INVALID_ORDER_STATUS'
  );

  const scope = { _id: validatedOrderId, storeId: validatedStoreId };
  const session = await mongoose.startSession();
  let updatedOrder;

  try {
    await session.withTransaction(async () => {
      const order = await Order.findOne(scope).session(session).lean();
      if (!order) {
        throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');
      }

      const previousStatus = order.verificationStatus;
      const rtoCountedAt = order.rtoCountedAt ?? null;
      const shouldCountRto = validatedStatus === 'RTO' && rtoCountedAt === null;
      const timestamp = new Date();
      const update = {
        $set: { verificationStatus: validatedStatus },
        $push: {
          auditLog: {
            action: 'ORDER_STATUS_UPDATED',
            actor: typeof actor === 'string' && actor.trim() ? actor : 'MERCHANT',
            note: `Status changed from ${previousStatus} to ${validatedStatus}`,
            timestamp,
          },
        },
      };
      if (shouldCountRto) {
        update.$set.rtoCountedAt = timestamp;
      }

      const updated = await Order.findOneAndUpdate(
        {
          ...scope,
          verificationStatus: previousStatus,
          rtoCountedAt,
        },
        update,
        { new: true, runValidators: true, session }
      );
      if (!updated) {
        throw new AppError(
          'Order status changed during update; retry the request',
          409,
          'ORDER_STATUS_CONFLICT'
        );
      }

      if (shouldCountRto) {
        if (!order.customerId) {
          throw new AppError(
            'Order customer is missing or not associated with this store',
            409,
            'ORDER_CUSTOMER_NOT_FOUND'
          );
        }

        const customer = await Customer.findOneAndUpdate(
          { _id: order.customerId, storeId: validatedStoreId },
          { $inc: { rtoCount: 1 } },
          { new: true, runValidators: true, session }
        );
        if (!customer) {
          throw new AppError(
            'Order customer is missing or not associated with this store',
            409,
            'ORDER_CUSTOMER_NOT_FOUND'
          );
        }
      }

      updatedOrder = updated;
    });
  } finally {
    await session.endSession();
  }

  return updatedOrder;
}
