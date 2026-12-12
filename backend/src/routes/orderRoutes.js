import { Router } from 'express';
import { processOrderConversation } from '../controllers/conversationController.js';
import {
  createStoreOrder,
  getStoreOrder,
  listStoreOrders,
  patchStoreOrderStatus,
  seedStoreDemoOrders,
} from '../controllers/orderController.js';
import { authMiddleware } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  createOrderBodySchema,
  orderIdParamsSchema,
  orderListQuerySchema,
  seedDemoOrdersBodySchema,
  updateOrderStatusBodySchema,
} from '../services/orderService.js';
import {
  customerMessageBodySchema,
  customerMessageParamsSchema,
} from '../services/orderWorkflow.js';

const router = Router();

router.post(
  '/seed-demo',
  authMiddleware,
  validate(seedDemoOrdersBodySchema),
  seedStoreDemoOrders
);
router.post('/', authMiddleware, validate(createOrderBodySchema), createStoreOrder);
router.get('/', authMiddleware, validate(orderListQuerySchema, 'query'), listStoreOrders);
router.get('/:orderId', authMiddleware, validate(orderIdParamsSchema, 'params'), getStoreOrder);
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
  validate(customerMessageParamsSchema, 'params'),
  validate(customerMessageBodySchema),
  processOrderConversation
);

export default router;
