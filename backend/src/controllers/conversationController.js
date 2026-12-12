import { AppError } from '../middleware/errorHandler.js';
import { processCustomerMessage } from '../services/orderWorkflow.js';

export async function processOrderConversation(req, res, next) {
  try {
    if (!req.storeId) {
      throw new AppError('Store not found for authenticated user', 404, 'STORE_NOT_FOUND');
    }

    const result = await processCustomerMessage({
      storeId: req.storeId,
      orderId: req.params.orderId,
      message: req.body.message,
    });
    return res.json(result);
  } catch (error) {
    if (error?.isOperational) {
      return next(error);
    }
    return next(
      new AppError(
        'Conversation processing failed',
        500,
        'CONVERSATION_PROCESSING_FAILED'
      )
    );
  }
}
