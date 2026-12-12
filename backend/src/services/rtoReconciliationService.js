import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import { Customer } from '../models/Customer.js';
import { Order } from '../models/Order.js';

const BATCH_SIZE = 100;

function idString(value) {
  return value == null ? null : value.toString();
}

function hashPlan(plan) {
  return createHash('sha256').update(JSON.stringify(plan)).digest('hex');
}

async function loadPendingRtoOrders() {
  const orders = [];
  let lastId;

  while (true) {
    const filter = {
      verificationStatus: 'RTO',
      rtoCountedAt: null,
      ...(lastId ? { _id: { $gt: lastId } } : {}),
    };
    const batch = await Order.find(filter)
      .select('_id storeId customerId')
      .sort({ _id: 1 })
      .limit(BATCH_SIZE)
      .lean();

    orders.push(...batch);
    if (batch.length < BATCH_SIZE) {
      return orders;
    }
    lastId = batch[batch.length - 1]._id;
  }
}

export async function createRtoReconciliationPlan() {
  const [orders, alreadyCountedCount] = await Promise.all([
    loadPendingRtoOrders(),
    Order.countDocuments({
      verificationStatus: 'RTO',
      rtoCountedAt: { $ne: null },
    }),
  ]);
  const validPairs = orders.filter(
    (order) =>
      mongoose.isValidObjectId(order._id) &&
      mongoose.isValidObjectId(order.storeId) &&
      mongoose.isValidObjectId(order.customerId)
  );
  const customerFilters = validPairs.map((order) => ({
    _id: order.customerId,
    storeId: order.storeId,
  }));
  const customers = customerFilters.length
    ? await Customer.find({ $or: customerFilters })
        .select('_id storeId rtoCount')
        .lean()
    : [];
  const customerByKey = new Map(
    customers.map((customer) => [
      `${idString(customer.storeId)}:${idString(customer._id)}`,
      customer,
    ])
  );

  const eligibleOrders = [];
  const invalidAssociations = [];
  for (const order of orders) {
    const orderId = idString(order._id);
    if (!mongoose.isValidObjectId(order._id)) {
      invalidAssociations.push({ orderId, reason: 'INVALID_ORDER_ID' });
      continue;
    }
    if (!mongoose.isValidObjectId(order.storeId)) {
      invalidAssociations.push({ orderId, reason: 'INVALID_STORE_ID' });
      continue;
    }
    if (!mongoose.isValidObjectId(order.customerId)) {
      invalidAssociations.push({ orderId, reason: 'INVALID_CUSTOMER_ID' });
      continue;
    }

    const storeId = idString(order.storeId);
    const customerId = idString(order.customerId);
    const customer = customerByKey.get(`${storeId}:${customerId}`);
    if (!customer) {
      invalidAssociations.push({ orderId, reason: 'CUSTOMER_NOT_FOUND_FOR_STORE' });
      continue;
    }

    eligibleOrders.push({
      orderId,
      storeId,
      customerId,
      currentRtoCount: customer.rtoCount,
    });
  }

  const plan = {
    pendingCount: orders.length,
    alreadyCountedCount,
    eligibleOrders,
    invalidAssociations,
  };
  return {
    ...plan,
    planHash: hashPlan(plan),
  };
}

async function applyRtoContribution(entry) {
  const session = await mongoose.startSession();
  let applied = false;
  try {
    await session.withTransaction(async () => {
      const now = new Date();
      const order = await Order.findOneAndUpdate(
        {
          _id: entry.orderId,
          storeId: entry.storeId,
          customerId: entry.customerId,
          verificationStatus: 'RTO',
          rtoCountedAt: null,
        },
        {
          $set: { rtoCountedAt: now },
          $push: {
            auditLog: {
              action: 'RTO_COUNT_RECONCILED',
              actor: 'SYSTEM',
              note: 'Historical RTO count reconciled',
              timestamp: now,
            },
          },
        },
        { new: true, runValidators: true, session }
      );
      if (!order) {
        return;
      }

      const customer = await Customer.findOneAndUpdate(
        { _id: entry.customerId, storeId: entry.storeId },
        { $inc: { rtoCount: 1 } },
        { new: true, runValidators: true, session }
      );
      if (!customer) {
        const error = new Error(
          `Customer association changed while reconciling order ${entry.orderId}`
        );
        error.code = 'RTO_CUSTOMER_NOT_FOUND';
        throw error;
      }
      applied = true;
    });
  } finally {
    await session.endSession();
  }
  return applied;
}

export async function reconcileHistoricalRtoCounts({ apply = false, confirmationHash } = {}) {
  const plan = await createRtoReconciliationPlan();
  if (!apply) {
    return { mode: 'dry-run', ...plan, appliedCount: 0 };
  }
  if (confirmationHash !== plan.planHash) {
    const error = new Error(
      'Reconciliation plan changed or confirmation hash is invalid; run a new dry-run'
    );
    error.code = 'RTO_RECONCILIATION_PLAN_MISMATCH';
    throw error;
  }

  let appliedCount = 0;
  let skippedCount = 0;
  for (const entry of plan.eligibleOrders) {
    if (await applyRtoContribution(entry)) {
      appliedCount += 1;
    } else {
      skippedCount += 1;
    }
  }
  return {
    mode: 'apply',
    ...plan,
    appliedCount,
    skippedCount,
  };
}
