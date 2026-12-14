import { AppError } from '../middleware/errorHandler.js';
import {
  createOrder,
  getOrderById,
  getDashboardSummary,
  listOrders,
  runFollowUpCycle,
  bulkUpdateOrderStatus,
  seedDemoOrders,
  updateOrderStatus,
} from '../services/orderService.js';

export async function createStoreOrder(req, res, next) {
  try {
    if (!req.storeId) {
      throw new AppError('Store not found for authenticated user', 404, 'STORE_NOT_FOUND');
    }

    const order = await createOrder({
      storeId: req.storeId,
      orderData: req.body,
    });

    return res.status(201).json({ order });
  } catch (error) {
    return next(error);
  }
}

export async function seedStoreDemoOrders(req, res, next) {
  try {
    if (!req.storeId) {
      throw new AppError('Store not found for authenticated user', 404, 'STORE_NOT_FOUND');
    }

    const result = await seedDemoOrders({ storeId: req.storeId });
    return res.status(result.createdCount > 0 ? 201 : 200).json(result);
  } catch (error) {
    return next(error);
  }
}

export async function getStoreDashboard(req, res, next) {
  try {
    if (!req.storeId) {
      throw new AppError('Store not found for authenticated user', 404, 'STORE_NOT_FOUND');
    }
    const summary = await getDashboardSummary({ storeId: req.storeId });
    return res.json(summary);
  } catch (error) {
    return next(error);
  }
}

export async function listStoreOrders(req, res, next) {
  try {
    const result = await listOrders({
      storeId: req.storeId,
      ...req.query,
    });
    return res.json(result);
  } catch (error) {
    return next(error);
  }
}

export async function getStoreOrder(req, res, next) {
  try {
    const order = await getOrderById({
      storeId: req.storeId,
      orderId: req.params.orderId,
    });
    return res.json({ order });
  } catch (error) {
    return next(error);
  }
}

export async function patchStoreOrderStatus(req, res, next) {
  try {
    const actor =
      req.user?._id?.toString() || req.user?.role || 'MERCHANT';
    const order = await updateOrderStatus({
      storeId: req.storeId,
      orderId: req.params.orderId,
      status: req.body.status,
      actor,
    });
    return res.json({ order });
  } catch (error) {
    return next(error);
  }
}

export async function runStoreFollowUps(req, res, next) {
  try {
    if (!req.storeId) {
      throw new AppError('Store not found for authenticated user', 404, 'STORE_NOT_FOUND');
    }
    const result = await runFollowUpCycle({ storeId: req.storeId });
    return res.json(result);
  } catch (error) {
    return next(error);
  }
}

export async function bulkStoreOrderStatus(req, res, next) {
  try {
    if (!req.storeId) {
      throw new AppError('Store not found for authenticated user', 404, 'STORE_NOT_FOUND');
    }
    const result = await bulkUpdateOrderStatus({
      storeId: req.storeId,
      orderIds: req.body.orderIds,
      status: req.body.status,
      actor: req.user?._id?.toString() || 'MERCHANT',
    });
    return res.json(result);
  } catch (error) {
    return next(error);
  }
}
