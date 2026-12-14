import mongoose from 'mongoose';
import { z } from 'zod';
import { AppError } from '../middleware/errorHandler.js';
import { Customer } from '../models/Customer.js';
import { ConversationMessage } from '../models/ConversationMessage.js';
import { Order } from '../models/Order.js';
import { validateAddressCompleteness } from '../utils/addressValidator.js';
import { validateKnowledgeCitations } from './citationValidator.js';
import { LLMServiceError, classifyCustomerMessage, generateGroundedAnswer } from './llmService.js';
import { searchKnowledge } from './olostep/knowledgeRetrievalService.js';
import { updateOrderStatus } from './orderService.js';

const ORDER_ID_PATTERN = /^[a-f\d]{24}$/i;
const MIN_CONFIDENCE = 0.75;
const MAX_HISTORY_MESSAGES = 10;
const MAX_KNOWLEDGE_CHUNKS = 5;
const MAX_KNOWLEDGE_CHUNK_CHARS = 3000;
const TERMINAL_STATUSES = new Set(['CONFIRMED', 'CANCELLED', 'RTO', 'UNREACHABLE']);
const KNOWLEDGE_CATEGORY_BY_QUESTION = {
  DELIVERY_POLICY: 'DELIVERY',
  RETURN_POLICY: 'RETURNS',
  PRODUCT: 'PRODUCT',
};

export const customerMessageBodySchema = z
  .object({
    message: z.string().trim().min(1).max(2000),
  })
  .strict();

export const customerMessageParamsSchema = z
  .object({
    orderId: z.string().regex(ORDER_ID_PATTERN, 'orderId must be a valid ID'),
  })
  .strict();

function validateStoreId(storeId) {
  if (storeId instanceof mongoose.Types.ObjectId) {
    return storeId;
  }
  if (typeof storeId === 'string' && ORDER_ID_PATTERN.test(storeId)) {
    return new mongoose.Types.ObjectId(storeId);
  }
  throw new AppError('Store not found for authenticated user', 404, 'STORE_NOT_FOUND');
}

function normalizeText(value) {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, ' ');
}

function toOrderSummary(order) {
  return {
    externalOrderId: order.externalOrderId,
    verificationStatus: order.verificationStatus,
    totalAmountPKR: order.totalAmountPKR,
    items: (Array.isArray(order.items) ? order.items : []).map(({ name, quantity }) => ({
      name,
      quantity,
    })),
    addressComplete: Boolean(order.shippingAddress?.isComplete),
  };
}

function safeKnowledgeChunks(chunks, storeId) {
  return (Array.isArray(chunks) ? chunks : [])
    .filter((chunk) => chunk?.storeId?.toString() === storeId.toString())
    .filter(
      (chunk) =>
        typeof chunk.content === 'string' &&
        typeof chunk.sourceUrl === 'string' &&
        /^https?:\/\//i.test(chunk.sourceUrl)
    )
    .slice(0, MAX_KNOWLEDGE_CHUNKS)
    .map((chunk) => ({
      title: typeof chunk.title === 'string' ? chunk.title.slice(0, 200) : '',
      sourceUrl: chunk.sourceUrl,
      category: chunk.category,
      content: chunk.content.slice(0, MAX_KNOWLEDGE_CHUNK_CHARS),
    }));
}

function replyForLanguage(replyLanguage, type) {
  const replies = {
    EN: {
      confirmed: 'Thank you. Your order has been confirmed.',
      cancelled: 'Your order has been cancelled as requested.',
      clarify: 'Could you please clarify what you need help with?',
      address: 'Please send your complete corrected address, including house or flat, street, area, and city.',
      addressConfirm: 'Thank you. I have noted this address. Please confirm that it is correct.',
      review: 'I could not safely resolve this automatically. Store support will review your message.',
      unknown: 'I could not verify that information from the store’s available content. Store support can confirm it for you.',
    },
    ROMAN_URDU: {
      confirmed: 'Shukriya, aap ka order confirm ho gaya hai.',
      cancelled: 'Aap ki darkhwast par order cancel kar diya gaya hai.',
      clarify: 'Barah-e-karam wazeh karein ke aap ko kis cheez mein madad chahiye.',
      address: 'Barah-e-karam mukammal durust address bhejein, jis mein house/flat, street, area aur city shamil hon.',
      addressConfirm: 'Shukriya, address note kar liya hai. Barah-e-karam tasdeeq karein ke yeh durust hai.',
      review: 'Main isay mehfooz tareeqay se khud process nahin kar saka. Store support aap ka paigham dekhegi.',
      unknown: 'Store ki mojooda maloomat se is baat ki tasdeeq nahin ho saki. Store support aap ko bata sakti hai.',
    },
    URDU: {
      confirmed: 'شکریہ، آپ کا آرڈر تصدیق ہو گیا ہے۔',
      cancelled: 'آپ کی درخواست پر آرڈر منسوخ کر دیا گیا ہے۔',
      clarify: 'براہ کرم واضح کریں کہ آپ کو کس چیز میں مدد چاہیے۔',
      address: 'براہ کرم مکمل درست پتہ بھیجیں، جس میں گھر یا فلیٹ، گلی، علاقہ اور شہر شامل ہوں۔',
      addressConfirm: 'شکریہ، پتہ نوٹ کر لیا ہے۔ براہ کرم تصدیق کریں کہ یہ درست ہے۔',
      review: 'میں اس پیغام کو خود محفوظ طریقے سے حل نہیں کر سکا۔ اسٹور سپورٹ اس کا جائزہ لے گی۔',
      unknown: 'اسٹور کی دستیاب معلومات سے اس کی تصدیق نہیں ہو سکی۔ اسٹور سپورٹ آپ کی مدد کر سکتی ہے۔',
    },
  };
  return replies[replyLanguage]?.[type] ?? replies.EN[type];
}

function statusIsTerminal(status) {
  return TERMINAL_STATUSES.has(status);
}

function sanitizeLlmError(error) {
  return error instanceof LLMServiceError
    ? error
    : new LLMServiceError('LLM provider request failed', 'LLM_PROVIDER_ERROR', 502);
}

async function setOrderStatusIfOpen({ order, storeId, orderId, status }) {
  if (order.verificationStatus === status || statusIsTerminal(order.verificationStatus)) {
    return order.verificationStatus;
  }
  const updated = await updateOrderStatus({
    storeId,
    orderId: orderId.toString(),
    status,
    actor: 'AI_AGENT',
  });
  return updated.verificationStatus;
}

async function markForHumanReview({ order, storeId, orderId }) {
  return setOrderStatusIfOpen({
    order,
    storeId,
    orderId,
    status: 'NEEDS_HUMAN_REVIEW',
  });
}

async function updateClarifiedAddress({ order, orderId, storeId, address }) {
  const completeness = validateAddressCompleteness({ raw: address });
  const session = await mongoose.startSession();
  let updatedOrder;
  try {
    await session.withTransaction(async () => {
      updatedOrder = await Order.findOneAndUpdate(
        {
          _id: orderId,
          storeId,
          verificationStatus: order.verificationStatus,
        },
        {
          $set: {
            shippingAddress: {
              raw: address,
              city: '',
              area: '',
              streetOrLandmark: '',
              isComplete: completeness.isComplete,
              missingFields: completeness.missingFields,
            },
            verificationStatus: 'CLARIFICATION_NEEDED',
          },
          $push: {
            auditLog: {
              action: 'CUSTOMER_ADDRESS_CLARIFIED',
              actor: 'AI_AGENT',
              note: 'Customer provided an address clarification',
              timestamp: new Date(),
            },
          },
        },
        { new: true, runValidators: true, session }
      );
      if (!updatedOrder) {
        throw new AppError(
          'Order changed while processing the customer message; retry',
          409,
          'ORDER_STATUS_CONFLICT'
        );
      }
    });
  } finally {
    await session.endSession();
  }
  return updatedOrder;
}

async function saveInboundMessage({ orderId, storeId, message, channel, whatsappMessageId }) {
  return ConversationMessage.create({
    orderId,
    storeId,
    direction: 'INBOUND',
    channel,
    ...(whatsappMessageId ? { whatsappMessageId } : {}),
    deliveryStatus: 'RECEIVED',
    body: message,
    detectedIntent: 'N/A',
  });
}

async function updateInboundIntent({ inboundMessage, orderId, storeId, intent }) {
  const updated = await ConversationMessage.findOneAndUpdate(
    {
      _id: inboundMessage._id,
      orderId,
      storeId,
      direction: 'INBOUND',
    },
    { $set: { detectedIntent: intent } },
    { new: true, runValidators: true }
  );
  if (!updated) {
    throw new AppError('Conversation message could not be updated', 500, 'MESSAGE_PERSISTENCE_FAILED');
  }
}

async function saveOutboundMessage({ orderId, storeId, body, intent, citations = [] }) {
  const message = await ConversationMessage.create({
    orderId,
    storeId,
    direction: 'OUTBOUND',
    channel: 'API',
    deliveryStatus: 'GENERATED',
    body,
    detectedIntent: intent,
    citations,
  });
  return message;
}

function buildResult({ orderId, intent, confidence, response, citations, orderStatus, escalated, reasonCode }) {
  return {
    orderId: orderId.toString(),
    intent,
    confidence,
    response,
    citations,
    orderStatus,
    escalated,
    ...(reasonCode ? { reasonCode } : {}),
  };
}

async function persistAndReturn({
  orderId,
  storeId,
  intent,
  confidence,
  response,
  citations = [],
  orderStatus,
  escalated = false,
  reasonCode,
}) {
  await saveOutboundMessage({ orderId, storeId, body: response, intent, citations });
  return buildResult({
    orderId,
    intent,
    confidence,
    response,
    citations,
    orderStatus,
    escalated,
    reasonCode,
  });
}

async function escalate({
  order,
  orderId,
  storeId,
  replyLanguage = 'EN',
  confidence = 0,
  reasonCode,
}) {
  const orderStatus = await markForHumanReview({ order, storeId, orderId });
  return persistAndReturn({
    orderId,
    storeId,
    intent: 'UNCLEAR',
    confidence,
    response: replyForLanguage(replyLanguage, 'review'),
    orderStatus,
    escalated: true,
    reasonCode,
  });
}

async function respondWithKnowledgeNotFound({ order, orderId, storeId, classification }) {
  const orderStatus = await markForHumanReview({ order, storeId, orderId });
  return persistAndReturn({
    orderId,
    storeId,
    intent: 'QUESTION',
    confidence: classification.confidence,
    response: replyForLanguage(classification.replyLanguage, 'unknown'),
    orderStatus,
    escalated: true,
    reasonCode: 'KNOWLEDGE_NOT_FOUND',
  });
}

async function processQuestion({
  order,
  orderId,
  storeId,
  message,
  history,
  classification,
}) {
  const category = KNOWLEDGE_CATEGORY_BY_QUESTION[classification.questionCategory];
  let chunks;
  try {
    const results = await searchKnowledge({
      storeId,
      query: message,
      ...(category ? { category } : {}),
      limit: MAX_KNOWLEDGE_CHUNKS,
    });
    chunks = safeKnowledgeChunks(results, storeId);
  } catch {
    return escalate({
      order,
      orderId,
      storeId,
      replyLanguage: classification.replyLanguage,
      confidence: classification.confidence,
      reasonCode: 'KNOWLEDGE_RETRIEVAL_FAILED',
    });
  }

  if (!chunks.length) {
    return respondWithKnowledgeNotFound({ order, orderId, storeId, classification });
  }

  let generated;
  try {
    generated = await generateGroundedAnswer({
      message,
      replyLanguage: classification.replyLanguage,
      questionCategory: classification.questionCategory,
      order: toOrderSummary(order),
      conversationHistory: history,
      knowledge: chunks.map(({ title, sourceUrl, category: chunkCategory, content }) => ({
        title,
        sourceUrl,
        category: chunkCategory,
        content,
      })),
    });
  } catch (error) {
    const safeError = sanitizeLlmError(error);
    return escalate({
      order,
      orderId,
      storeId,
      replyLanguage: classification.replyLanguage,
      confidence: classification.confidence,
      reasonCode: safeError.code,
    });
  }

  if (!generated.sufficientEvidence) {
    return respondWithKnowledgeNotFound({ order, orderId, storeId, classification });
  }

  const citations = validateKnowledgeCitations(generated.citations, chunks);
  const response = generated.answer.replace(/https?:\/\/\S+/gi, '').trim();
  if (!citations || !response) {
    return escalate({
      order,
      orderId,
      storeId,
      replyLanguage: classification.replyLanguage,
      confidence: classification.confidence,
      reasonCode: 'LLM_INVALID_RESPONSE',
    });
  }

  const orderStatus = await setOrderStatusIfOpen({
    order,
    storeId,
    orderId,
    status: 'AWAITING_REPLY',
  });
  return persistAndReturn({
    orderId,
    storeId,
    intent: 'QUESTION',
    confidence: classification.confidence,
    response,
    citations,
    orderStatus,
  });
}

export async function processCustomerMessage({
  storeId,
  orderId: orderIdInput,
  message: messageInput,
  channel = 'API',
  whatsappMessageId,
} = {}) {
  const validatedStoreId = validateStoreId(storeId);
  const params = customerMessageParamsSchema.safeParse({ orderId: orderIdInput });
  if (!params.success) {
    throw new AppError('Order ID is invalid', 400, 'INVALID_ORDER_ID');
  }
  const body = customerMessageBodySchema.safeParse({ message: messageInput });
  if (!body.success) {
    throw new AppError('Customer message is invalid', 400, 'INVALID_CUSTOMER_MESSAGE');
  }
  if (!['API', 'WHATSAPP_CLOUD'].includes(channel)) {
    throw new AppError('Conversation channel is invalid', 400, 'INVALID_CONVERSATION_CHANNEL');
  }
  const orderId = new mongoose.Types.ObjectId(params.data.orderId);

  const order = await Order.findOne({ _id: orderId, storeId: validatedStoreId }).lean();
  if (!order) {
    throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');
  }
  if (!order.customerId) {
    throw new AppError('Order customer association is invalid', 409, 'ORDER_CUSTOMER_NOT_FOUND');
  }
  const customer = await Customer.findOne({
    _id: order.customerId,
    storeId: validatedStoreId,
  })
    .select('_id')
    .lean();
  if (!customer) {
    throw new AppError('Order customer association is invalid', 409, 'ORDER_CUSTOMER_NOT_FOUND');
  }

  const previousMessages = await ConversationMessage.find({
    orderId,
    storeId: validatedStoreId,
  })
    .sort({ createdAt: -1 })
    .limit(MAX_HISTORY_MESSAGES)
    .lean();
  const history = previousMessages
    .reverse()
    .map(({ direction, body }) => ({
      role: direction === 'INBOUND' ? 'CUSTOMER' : 'ASSISTANT',
      content: typeof body === 'string' ? body.slice(0, 2000) : '',
    }));
  const message = body.data.message;
  const inboundMessage = await saveInboundMessage({
    orderId,
    storeId: validatedStoreId,
    message,
    channel,
    whatsappMessageId,
  });

  let classification;
  try {
    classification = await classifyCustomerMessage({
      message,
      order: toOrderSummary(order),
      conversationHistory: history,
    });
  } catch (error) {
    const safeError = sanitizeLlmError(error);
    await updateInboundIntent({
      inboundMessage,
      orderId,
      storeId: validatedStoreId,
      intent: 'UNCLEAR',
    });
    return escalate({
      order,
      orderId,
      storeId: validatedStoreId,
      reasonCode: safeError.code,
    });
  }

  const intent =
    classification.confidence >= MIN_CONFIDENCE ? classification.intent : 'UNCLEAR';
  await updateInboundIntent({
    inboundMessage,
    orderId,
    storeId: validatedStoreId,
    intent,
  });

  if (intent === 'UNCLEAR') {
    return escalate({
      order,
      orderId,
      storeId: validatedStoreId,
      replyLanguage: classification.replyLanguage,
      confidence: classification.confidence,
      reasonCode: 'LOW_CONFIDENCE_INTENT',
    });
  }

  if (intent === 'QUESTION') {
    return processQuestion({
      order,
      orderId,
      storeId: validatedStoreId,
      message,
      history,
      classification,
    });
  }

  if (intent === 'CONFIRM' || intent === 'CANCEL') {
    const targetStatus = intent === 'CONFIRM' ? 'CONFIRMED' : 'CANCELLED';
    const oppositeStatus = intent === 'CONFIRM' ? 'CANCELLED' : 'CONFIRMED';
    if (order.verificationStatus === targetStatus) {
      return persistAndReturn({
        orderId,
        storeId: validatedStoreId,
        intent,
        confidence: classification.confidence,
        response: replyForLanguage(
          classification.replyLanguage,
          intent === 'CONFIRM' ? 'confirmed' : 'cancelled'
        ),
        orderStatus: order.verificationStatus,
      });
    }
    if (order.verificationStatus === oppositeStatus || statusIsTerminal(order.verificationStatus)) {
      return escalate({
        order,
        orderId,
        storeId: validatedStoreId,
        replyLanguage: classification.replyLanguage,
        confidence: classification.confidence,
        reasonCode: 'ORDER_STATUS_CONFLICT',
      });
    }
    const updatedStatus = await setOrderStatusIfOpen({
      order,
      storeId: validatedStoreId,
      orderId,
      status: targetStatus,
    });
    return persistAndReturn({
      orderId,
      storeId: validatedStoreId,
      intent,
      confidence: classification.confidence,
      response: replyForLanguage(classification.replyLanguage, intent === 'CONFIRM' ? 'confirmed' : 'cancelled'),
      orderStatus: updatedStatus,
    });
  }

  if (intent === 'CLARIFY' || intent === 'CLARIFY_ADDRESS') {
    if (statusIsTerminal(order.verificationStatus)) {
      return escalate({
        order,
        orderId,
        storeId: validatedStoreId,
        replyLanguage: classification.replyLanguage,
        confidence: classification.confidence,
        reasonCode: 'ORDER_STATUS_CONFLICT',
      });
    }

    if (
      intent === 'CLARIFY_ADDRESS' &&
      classification.extractedAddress &&
      normalizeText(message).includes(normalizeText(classification.extractedAddress))
    ) {
      const updatedOrder = await updateClarifiedAddress({
        order,
        orderId,
        storeId: validatedStoreId,
        address: classification.extractedAddress,
      });
      return persistAndReturn({
        orderId,
        storeId: validatedStoreId,
        intent,
        confidence: classification.confidence,
        response: replyForLanguage(
          classification.replyLanguage,
          updatedOrder.shippingAddress.isComplete ? 'addressConfirm' : 'address'
        ),
        orderStatus: updatedOrder.verificationStatus,
      });
    }

    const orderStatus = await setOrderStatusIfOpen({
      order,
      storeId: validatedStoreId,
      orderId,
      status: 'CLARIFICATION_NEEDED',
    });
    return persistAndReturn({
      orderId,
      storeId: validatedStoreId,
      intent,
      confidence: classification.confidence,
      response: replyForLanguage(
        classification.replyLanguage,
        intent === 'CLARIFY_ADDRESS' ? 'address' : 'clarify'
      ),
      orderStatus,
    });
  }

  return escalate({
    order,
    orderId,
    storeId: validatedStoreId,
    replyLanguage: classification.replyLanguage,
    confidence: classification.confidence,
    reasonCode: 'UNSUPPORTED_INTENT',
  });
}
