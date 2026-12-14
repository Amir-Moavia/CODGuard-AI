import { AppError } from '../middleware/errorHandler.js';
import { processCustomerMessage } from '../services/orderWorkflow.js';
import { ConversationMessage } from '../models/ConversationMessage.js';
import mongoose from 'mongoose';

export async function getOrderConversation(req, res, next) {
  try {
    if (!req.storeId) {
      throw new AppError('Store not found for authenticated user', 404, 'STORE_NOT_FOUND');
    }
    if (!mongoose.isValidObjectId(req.params.orderId)) {
      throw new AppError('Order ID is invalid', 400, 'INVALID_ORDER_ID');
    }

    const messages = await ConversationMessage.find({
      storeId: req.storeId,
      orderId: req.params.orderId,
    })
      .sort({ createdAt: 1, _id: 1 })
      .limit(200)
      .lean();

    return res.json({
      orderId: req.params.orderId,
      messages,
    });
  } catch (error) {
    return next(error);
  }
}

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
