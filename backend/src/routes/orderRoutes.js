import { Router } from 'express';
import { getOrderConversation, processOrderConversation } from '../controllers/conversationController.js';
import {
  createStoreOrder,
  getStoreDashboard,
  getStoreOrder,
  listStoreOrders,
  patchStoreOrderStatus,
  runStoreFollowUps,
  bulkStoreOrderStatus,
  seedStoreDemoOrders,
} from '../controllers/orderController.js';
import { authMiddleware } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import {
  createOrderBodySchema,
  orderIdParamsSchema,
  orderListQuerySchema,
  seedDemoOrdersBodySchema,
  bulkOrderStatusBodySchema,
  updateOrderStatusBodySchema,
} from '../services/orderService.js';
import {
  customerMessageBodySchema,
  customerMessageParamsSchema,
} from '../services/orderWorkflow.js';

const router = Router();
const conversationRateLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 30 });

router.get('/analytics', authMiddleware, getStoreDashboard);
router.post(
  '/follow-ups/run',
  authMiddleware,
  runStoreFollowUps
);
router.post(
  '/bulk-status',
  authMiddleware,
  validate(bulkOrderStatusBodySchema),
  bulkStoreOrderStatus
);
router.post(
  '/seed-demo',
  authMiddleware,
  validate(seedDemoOrdersBodySchema),
  seedStoreDemoOrders
);
router.post('/', authMiddleware, validate(createOrderBodySchema), createStoreOrder);
router.get('/', authMiddleware, validate(orderListQuerySchema, 'query'), listStoreOrders);
router.get('/:orderId', authMiddleware, validate(orderIdParamsSchema, 'params'), getStoreOrder);
router.get(
  '/:orderId/conversation',
  authMiddleware,
  validate(customerMessageParamsSchema, 'params'),
  getOrderConversation
);
router.patch(
  '/:orderId/status',
  authMiddleware,
  validate(orderIdParamsSchema, 'params'),
  validate(updateOrderStatusBodySchema),
  patchStoreOrderStatus
);
router.post(
  '/:orderId/conversation',
  authMiddleware,
  conversationRateLimiter,
  validate(customerMessageParamsSchema, 'params'),
  validate(customerMessageBodySchema),
  processOrderConversation
);

export default router;
