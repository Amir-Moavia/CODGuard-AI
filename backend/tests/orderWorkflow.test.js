import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import { Customer } from '../src/models/Customer.js';
import { ConversationMessage } from '../src/models/ConversationMessage.js';
import { Order } from '../src/models/Order.js';

const mocks = vi.hoisted(() => ({
  classifyCustomerMessage: vi.fn(),
  generateGroundedAnswer: vi.fn(),
  searchKnowledge: vi.fn(),
  updateOrderStatus: vi.fn(),
}));

vi.mock('../src/services/llmService.js', () => ({
  LLMServiceError: class LLMServiceError extends Error {
    constructor(message, code, statusCode = 502) {
      super(message);
      this.code = code;
      this.statusCode = statusCode;
    }
  },
  classifyCustomerMessage: mocks.classifyCustomerMessage,
  generateGroundedAnswer: mocks.generateGroundedAnswer,
}));
vi.mock('../src/services/olostep/knowledgeRetrievalService.js', () => ({
  searchKnowledge: mocks.searchKnowledge,
}));
vi.mock('../src/services/orderService.js', () => ({
  updateOrderStatus: mocks.updateOrderStatus,
}));

import { LLMServiceError } from '../src/services/llmService.js';
import { processCustomerMessage } from '../src/services/orderWorkflow.js';

const objectId = () => new mongoose.Types.ObjectId();
const sameId = (left, right) => left?.toString() === right?.toString();

function createHarness({
  initialMessages = [],
  orderStatus = 'PENDING_VERIFICATION',
  customerExists = true,
} = {}) {
  const storeId = objectId();
  const orderId = objectId();
  const customerId = objectId();
  const messages = initialMessages.map((message) => ({ ...message }));
  const order = {
    _id: orderId,
    storeId,
    customerId,
    externalOrderId: 'PK-0001',
    verificationStatus: orderStatus,
    totalAmountPKR: 4500,
    items: [{ name: 'Cotton Kurta', quantity: 1 }],
    shippingAddress: { raw: 'House 10, Street 4, Lahore', isComplete: true },
  };
  const session = {
    withTransaction: vi.fn(async (callback) => callback()),
    endSession: vi.fn().mockResolvedValue(undefined),
  };

  vi.spyOn(mongoose, 'startSession').mockResolvedValue(session);
  vi.spyOn(Order, 'findOne').mockImplementation((filter) => ({
    lean: vi.fn().mockResolvedValue(
      sameId(filter._id, orderId) && sameId(filter.storeId, storeId)
        ? { ...order, items: order.items.map((item) => ({ ...item })) }
        : null
    ),
  }));
  vi.spyOn(Customer, 'findOne').mockImplementation((filter) => {
    const query = {
      select: vi.fn(() => query),
      lean: vi.fn().mockResolvedValue(
        customerExists && sameId(filter._id, customerId) && sameId(filter.storeId, storeId)
          ? { _id: customerId }
          : null
      ),
    };
    return query;
  });
  vi.spyOn(ConversationMessage, 'find').mockImplementation((filter) => {
    const query = {
      sort: vi.fn(() => query),
      limit: vi.fn(() => query),
      lean: vi.fn().mockResolvedValue(
        filter.orderId.toString() === orderId.toString() &&
          filter.storeId.toString() === storeId.toString()
          ? messages.slice(-10).reverse()
          : []
      ),
    };
    return query;
  });
  vi.spyOn(ConversationMessage, 'create').mockImplementation(async (data) => {
    const created = { _id: objectId(), ...data };
    messages.push(created);
    return created;
  });
  vi.spyOn(ConversationMessage, 'findOneAndUpdate').mockImplementation(
    async (filter, update) => {
      const message = messages.find(
        (candidate) =>
          sameId(candidate._id, filter._id) &&
          sameId(candidate.orderId, filter.orderId) &&
          sameId(candidate.storeId, filter.storeId) &&
          candidate.direction === filter.direction
      );
      if (!message) return null;
      Object.assign(message, update.$set);
      return message;
    }
  );
  vi.spyOn(Order, 'findOneAndUpdate').mockImplementation(async (filter, update) => {
    if (
      !sameId(filter._id, orderId) ||
      !sameId(filter.storeId, storeId) ||
      order.verificationStatus !== filter.verificationStatus
    ) {
      return null;
    }
    Object.assign(order, update.$set);
    order.auditLog = [...(order.auditLog ?? []), update.$push.auditLog];
    return { ...order };
  });

  mocks.updateOrderStatus.mockImplementation(async ({ orderId: requestOrderId, status }) => {
    if (typeof requestOrderId !== 'string' || !mongoose.isValidObjectId(requestOrderId)) {
      throw Object.assign(new Error('Order ID is invalid'), { code: 'INVALID_ORDER_ID' });
    }
    order.verificationStatus = status;
    return { ...order };
  });
  mocks.classifyCustomerMessage.mockResolvedValue({
    intent: 'UNCLEAR',
    confidence: 0.3,
    extractedAddress: null,
    replyLanguage: 'EN',
    questionCategory: 'NONE',
  });
  mocks.searchKnowledge.mockResolvedValue([]);
  mocks.generateGroundedAnswer.mockResolvedValue({
    sufficientEvidence: true,
    answer: 'Delivery normally takes three working days.',
    citations: [{
      url: 'https://shop.example/delivery',
      evidence: 'Delivery normally takes three working days.',
    }],
  });

  return { storeId, orderId, customerId, order, messages, session };
}

describe('Phase 5 order conversation workflow', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mocks.classifyCustomerMessage.mockReset();
    mocks.generateGroundedAnswer.mockReset();
    mocks.searchKnowledge.mockReset();
    mocks.updateOrderStatus.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('confirms an order only after the status workflow completes and persists both messages', async () => {
    const { storeId, orderId, messages } = createHarness();
    mocks.classifyCustomerMessage.mockResolvedValue({
      intent: 'CONFIRM',
      confidence: 0.98,
      extractedAddress: null,
      replyLanguage: 'ROMAN_URDU',
      questionCategory: 'NONE',
    });

    const result = await processCustomerMessage({
      storeId,
      orderId: orderId.toString(),
      message: 'Haan order confirm hai',
    });

    expect(mocks.updateOrderStatus).toHaveBeenCalledWith({
      storeId,
      orderId: orderId.toString(),
      status: 'CONFIRMED',
      actor: 'AI_AGENT',
    });
    expect(result).toMatchObject({
      intent: 'CONFIRM',
      orderStatus: 'CONFIRMED',
      response: 'Shukriya, aap ka order confirm ho gaya hai.',
      escalated: false,
    });
    expect(messages.map(({ direction }) => direction)).toEqual(['INBOUND', 'OUTBOUND']);
    expect(messages[0]).toMatchObject({
      channel: 'API',
      deliveryStatus: 'RECEIVED',
      detectedIntent: 'CONFIRM',
    });
    expect(messages[1]).toMatchObject({
      channel: 'API',
      deliveryStatus: 'GENERATED',
      detectedIntent: 'CONFIRM',
    });
    expect(JSON.stringify(result)).not.toContain('customerId');
  });

  it('cancels an order through the validated status service', async () => {
    const { storeId, orderId } = createHarness();
    mocks.classifyCustomerMessage.mockResolvedValue({
      intent: 'CANCEL',
      confidence: 0.91,
      extractedAddress: null,
      replyLanguage: 'EN',
      questionCategory: 'NONE',
    });

    const result = await processCustomerMessage({
      storeId,
      orderId: orderId.toString(),
      message: 'Please cancel my order',
    });

    expect(mocks.updateOrderStatus).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'CANCELLED', actor: 'AI_AGENT' })
    );
    expect(result.orderStatus).toBe('CANCELLED');
    expect(result.response).toContain('cancelled');
  });

  it('repeats an acknowledgement without rewriting an already completed matching status', async () => {
    const { storeId, orderId } = createHarness({ orderStatus: 'CONFIRMED' });
    mocks.classifyCustomerMessage.mockResolvedValue({
      intent: 'CONFIRM',
      confidence: 0.96,
      extractedAddress: null,
      replyLanguage: 'EN',
      questionCategory: 'NONE',
    });

    const result = await processCustomerMessage({
      storeId,
      orderId: orderId.toString(),
      message: 'Yes, that is the correct order.',
    });

    expect(result.orderStatus).toBe('CONFIRMED');
    expect(result.response).toContain('order has been confirmed');
    expect(mocks.updateOrderStatus).not.toHaveBeenCalled();
  });

  it('routes explicit clarification messages to CLARIFICATION_NEEDED', async () => {
    const { storeId, orderId } = createHarness();
    mocks.classifyCustomerMessage.mockResolvedValue({
      intent: 'CLARIFY',
      confidence: 0.88,
      extractedAddress: null,
      replyLanguage: 'EN',
      questionCategory: 'NONE',
    });

    const result = await processCustomerMessage({
      storeId,
      orderId: orderId.toString(),
      message: 'Can you explain what you need?',
    });

    expect(result).toMatchObject({
      intent: 'CLARIFY',
      orderStatus: 'CLARIFICATION_NEEDED',
    });
    expect(result.response).toContain('clarify');
  });

  it('stores an address correction and asks the customer to confirm it', async () => {
    const { storeId, orderId, order, session } = createHarness();
    const address = 'House 27, Street 8, Gulberg, Lahore';
    mocks.classifyCustomerMessage.mockResolvedValue({
      intent: 'CLARIFY_ADDRESS',
      confidence: 0.9,
      extractedAddress: address,
      replyLanguage: 'EN',
      questionCategory: 'NONE',
    });

    const result = await processCustomerMessage({
      storeId,
      orderId: orderId.toString(),
      message: `My correct address is ${address}`,
    });

    expect(order.shippingAddress).toMatchObject({ raw: address, isComplete: true });
    expect(order.verificationStatus).toBe('CLARIFICATION_NEEDED');
    expect(session.withTransaction).toHaveBeenCalledOnce();
    expect(result.response).toContain('Please confirm');
  });

  it('does not store an address the LLM extracted from outside the customer message', async () => {
    const { storeId, orderId, order } = createHarness();
    mocks.classifyCustomerMessage.mockResolvedValue({
      intent: 'CLARIFY_ADDRESS',
      confidence: 0.9,
      extractedAddress: 'Invented House 99, Islamabad',
      replyLanguage: 'EN',
      questionCategory: 'NONE',
    });

    const result = await processCustomerMessage({
      storeId,
      orderId: orderId.toString(),
      message: 'My address has changed',
    });

    expect(order.shippingAddress.raw).toBe('House 10, Street 4, Lahore');
    expect(result.orderStatus).toBe('CLARIFICATION_NEEDED');
    expect(result.response).toContain('complete corrected address');
  });

  it('retrieves delivery-policy knowledge in store scope and returns validated citations', async () => {
    const { storeId, orderId } = createHarness();
    const sourceUrl = 'https://shop.example/delivery';
    mocks.classifyCustomerMessage.mockResolvedValue({
      intent: 'QUESTION',
      confidence: 0.94,
      extractedAddress: null,
      replyLanguage: 'EN',
      questionCategory: 'DELIVERY_POLICY',
    });
    mocks.searchKnowledge.mockResolvedValue([
      {
        storeId,
        title: 'Delivery Policy',
        sourceUrl,
        category: 'DELIVERY',
        content: 'Delivery normally takes three working days.',
      },
    ]);

    const result = await processCustomerMessage({
      storeId,
      orderId: orderId.toString(),
      message: 'How long does delivery take?',
    });

    expect(mocks.searchKnowledge).toHaveBeenCalledWith({
      storeId,
      query: 'How long does delivery take?',
      category: 'DELIVERY',
      limit: 5,
    });
    expect(mocks.generateGroundedAnswer).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'How long does delivery take?',
        replyLanguage: 'EN',
        questionCategory: 'DELIVERY_POLICY',
        knowledge: [expect.objectContaining({ sourceUrl, category: 'DELIVERY' })],
      })
    );
    expect(result.citations).toEqual([{ title: 'Delivery Policy', url: sourceUrl }]);
    expect(result.orderStatus).toBe('AWAITING_REPLY');
  });

  it('updates question status with a string order ID accepted by the status service', async () => {
    const { storeId, orderId } = createHarness();
    mocks.classifyCustomerMessage.mockResolvedValue({
      intent: 'QUESTION',
      confidence: 0.94,
      extractedAddress: null,
      replyLanguage: 'EN',
      questionCategory: 'DELIVERY_POLICY',
    });
    mocks.searchKnowledge.mockResolvedValue([
      {
        storeId,
        title: 'Delivery Policy',
        sourceUrl: 'https://shop.example/delivery',
        category: 'DELIVERY',
        content: 'Delivery normally takes three working days.',
      },
    ]);

    const result = await processCustomerMessage({
      storeId,
      orderId: orderId.toString(),
      message: 'How long does delivery take?',
    });

    expect(mocks.updateOrderStatus).toHaveBeenCalledWith({
      storeId,
      orderId: orderId.toString(),
      status: 'AWAITING_REPLY',
      actor: 'AI_AGENT',
    });
    expect(result.orderStatus).toBe('AWAITING_REPLY');
    expect(result.intent).toBe('QUESTION');
  });

  it.each([
    ['RETURN_POLICY', 'RETURNS', 'What is the return period?', 'Returns are accepted within 30 days.'],
    ['PRODUCT', 'PRODUCT', 'What material is the kurta?', 'The product is made from cotton.'],
  ])('uses the %s knowledge category and answers with supporting evidence', async (
    questionCategory,
    category,
    message,
    evidence
  ) => {
    const { storeId, orderId } = createHarness();
    mocks.classifyCustomerMessage.mockResolvedValue({
      intent: 'QUESTION',
      confidence: 0.9,
      extractedAddress: null,
      replyLanguage: 'EN',
      questionCategory,
    });
    const sourceUrl = `https://shop.example/${category.toLowerCase()}`;
    mocks.searchKnowledge.mockResolvedValue([{
      storeId,
      title: category,
      sourceUrl,
      category,
      content: evidence,
    }]);
    mocks.generateGroundedAnswer.mockResolvedValue({
      sufficientEvidence: true,
      answer: evidence,
      citations: [{ url: sourceUrl, evidence }],
    });

    const result = await processCustomerMessage({
      storeId,
      orderId: orderId.toString(),
      message,
    });

    expect(mocks.searchKnowledge).toHaveBeenCalledWith(
      expect.objectContaining({ storeId, category })
    );
    expect(result.orderStatus).toBe('AWAITING_REPLY');
    expect(result.citations).toEqual([{ title: category, url: sourceUrl }]);
  });

  it('classifies product questions and passes only same-store knowledge to the LLM', async () => {
    const { storeId, orderId } = createHarness();
    const otherStoreId = objectId();
    mocks.classifyCustomerMessage.mockResolvedValue({
      intent: 'QUESTION',
      confidence: 0.9,
      extractedAddress: null,
      replyLanguage: 'EN',
      questionCategory: 'PRODUCT',
    });
    mocks.searchKnowledge.mockResolvedValue([
      {
        storeId: otherStoreId,
        title: 'Foreign product',
        sourceUrl: 'https://other.example/product',
        content: 'Should not be shared.',
      },
      {
        storeId,
        title: 'Product details',
        sourceUrl: 'https://shop.example/product',
        content: 'Cotton fabric.',
      },
    ]);
    mocks.generateGroundedAnswer.mockResolvedValue({
      sufficientEvidence: true,
      answer: 'The product is cotton.',
      citations: [{
        url: 'https://shop.example/product',
        evidence: 'Cotton fabric.',
      }],
    });

    const result = await processCustomerMessage({
      storeId,
      orderId: orderId.toString(),
      message: 'What material is the kurta?',
    });

    expect(mocks.searchKnowledge).toHaveBeenCalledWith(
      expect.objectContaining({ storeId, category: 'PRODUCT' })
    );
    expect(mocks.generateGroundedAnswer.mock.calls[0][0].knowledge).toHaveLength(1);
    expect(mocks.generateGroundedAnswer.mock.calls[0][0].knowledge[0].title).toBe(
      'Product details'
    );
    expect(result.citations[0].url).toBe('https://shop.example/product');
  });

  it('returns an explicit unverified fallback and escalates when knowledge is absent', async () => {
    const { storeId, orderId } = createHarness();
    mocks.classifyCustomerMessage.mockResolvedValue({
      intent: 'QUESTION',
      confidence: 0.9,
      extractedAddress: null,
      replyLanguage: 'ROMAN_URDU',
      questionCategory: 'RETURN_POLICY',
    });
    mocks.searchKnowledge.mockResolvedValue([]);

    const result = await processCustomerMessage({
      storeId,
      orderId: orderId.toString(),
      message: 'Return policy kya hai?',
    });

    expect(result).toMatchObject({
      intent: 'QUESTION',
      citations: [],
      escalated: true,
      reasonCode: 'KNOWLEDGE_NOT_FOUND',
      orderStatus: 'NEEDS_HUMAN_REVIEW',
    });
    expect(result.response).toContain('tasdeeq nahin ho saki');
    expect(mocks.generateGroundedAnswer).not.toHaveBeenCalled();
  });

  it('abstains on unsupported delivery questions when store knowledge is insufficient', async () => {
    const { storeId, orderId } = createHarness();
    mocks.classifyCustomerMessage.mockResolvedValue({
      intent: 'QUESTION',
      confidence: 0.93,
      extractedAddress: null,
      replyLanguage: 'EN',
      questionCategory: 'DELIVERY_POLICY',
    });
    mocks.searchKnowledge.mockResolvedValue([]);

    const result = await processCustomerMessage({
      storeId,
      orderId: orderId.toString(),
      message: 'Do you offer international delivery to Antarctica?',
    });

    expect(result).toMatchObject({
      intent: 'QUESTION',
      orderStatus: 'NEEDS_HUMAN_REVIEW',
      escalated: true,
      reasonCode: 'KNOWLEDGE_NOT_FOUND',
      citations: [],
    });
    expect(result.response).toContain('could not verify');
    expect(mocks.generateGroundedAnswer).not.toHaveBeenCalled();
    expect(mocks.searchKnowledge).toHaveBeenCalledWith({
      storeId,
      query: 'Do you offer international delivery to Antarctica?',
      category: 'DELIVERY',
      limit: 5,
    });
  });

  it('abstains and escalates when retrieved delivery content does not answer the specific question', async () => {
    const { storeId, orderId } = createHarness();
    const sourceUrl = 'https://shop.example/delivery';
    mocks.classifyCustomerMessage.mockResolvedValue({
      intent: 'QUESTION',
      confidence: 0.95,
      extractedAddress: null,
      replyLanguage: 'EN',
      questionCategory: 'DELIVERY_POLICY',
    });
    mocks.searchKnowledge.mockResolvedValue([{
      storeId,
      title: 'Delivery Policy',
      sourceUrl,
      category: 'DELIVERY',
      content: 'Delivery normally takes three working days. Free shipping applies above $100.',
    }]);
    mocks.generateGroundedAnswer.mockResolvedValue({
      sufficientEvidence: false,
      answer: 'I cannot verify international delivery to Antarctica.',
      citations: [],
    });

    const result = await processCustomerMessage({
      storeId,
      orderId: orderId.toString(),
      message: 'Do you offer international delivery to Antarctica?',
    });

    expect(mocks.generateGroundedAnswer).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Do you offer international delivery to Antarctica?',
        knowledge: [expect.objectContaining({ sourceUrl })],
      })
    );
    expect(result).toMatchObject({
      intent: 'QUESTION',
      reasonCode: 'KNOWLEDGE_NOT_FOUND',
      orderStatus: 'NEEDS_HUMAN_REVIEW',
      escalated: true,
      citations: [],
    });
    expect(result.response).toContain('could not verify');
    expect(mocks.updateOrderStatus).toHaveBeenCalledWith(expect.objectContaining({
      status: 'NEEDS_HUMAN_REVIEW',
    }));
  });

  it('searches general store questions without applying a category filter', async () => {
    const { storeId, orderId } = createHarness();
    mocks.classifyCustomerMessage.mockResolvedValue({
      intent: 'QUESTION',
      confidence: 0.9,
      extractedAddress: null,
      replyLanguage: 'EN',
      questionCategory: 'GENERAL_STORE',
    });

    await processCustomerMessage({
      storeId,
      orderId: orderId.toString(),
      message: 'Where is your store located?',
    });

    expect(mocks.searchKnowledge).toHaveBeenCalledWith({
      storeId,
      query: 'Where is your store located?',
      limit: 5,
    });
  });

  it('escalates safely when knowledge retrieval fails', async () => {
    const { storeId, orderId } = createHarness();
    mocks.classifyCustomerMessage.mockResolvedValue({
      intent: 'QUESTION',
      confidence: 0.9,
      extractedAddress: null,
      replyLanguage: 'EN',
      questionCategory: 'GENERAL_STORE',
    });
    mocks.searchKnowledge.mockRejectedValue(new Error('database connection string'));

    const result = await processCustomerMessage({
      storeId,
      orderId: orderId.toString(),
      message: 'What are your store hours?',
    });

    expect(result).toMatchObject({
      escalated: true,
      reasonCode: 'KNOWLEDGE_RETRIEVAL_FAILED',
      orderStatus: 'NEEDS_HUMAN_REVIEW',
    });
    expect(JSON.stringify(result)).not.toContain('database connection string');
  });

  it('does not answer with fabricated citations and escalates malformed grounded output', async () => {
    const { storeId, orderId } = createHarness();
    mocks.classifyCustomerMessage.mockResolvedValue({
      intent: 'QUESTION',
      confidence: 0.9,
      extractedAddress: null,
      replyLanguage: 'EN',
      questionCategory: 'GENERAL_STORE',
    });
    mocks.searchKnowledge.mockResolvedValue([{
      storeId,
      title: 'FAQ',
      sourceUrl: 'https://shop.example/faq',
      content: 'Store FAQ.',
    }]);
    mocks.generateGroundedAnswer.mockResolvedValue({
      sufficientEvidence: true,
      answer: 'We have a 30-day policy.',
      citations: [{
        url: 'https://fake.example/returns',
        evidence: 'We have a 30-day policy.',
      }],
    });

    const result = await processCustomerMessage({
      storeId,
      orderId: orderId.toString(),
      message: 'What is your return policy?',
    });

    expect(result).toMatchObject({
      intent: 'UNCLEAR',
      escalated: true,
      reasonCode: 'LLM_INVALID_RESPONSE',
      citations: [],
    });
    expect(result.response).toContain('Store support will review');
  });

  it('escalates low-confidence and unclear intents without changing to a claimed outcome', async () => {
    const { storeId, orderId } = createHarness();
    mocks.classifyCustomerMessage.mockResolvedValue({
      intent: 'CONFIRM',
      confidence: 0.4,
      extractedAddress: null,
      replyLanguage: 'EN',
      questionCategory: 'NONE',
    });

    const result = await processCustomerMessage({
      storeId,
      orderId: orderId.toString(),
      message: 'Maybe, not sure',
    });

    expect(result).toMatchObject({
      intent: 'UNCLEAR',
      orderStatus: 'NEEDS_HUMAN_REVIEW',
      escalated: true,
      reasonCode: 'LOW_CONFIDENCE_INTENT',
    });
    expect(mocks.updateOrderStatus).not.toHaveBeenCalledWith(
      expect.objectContaining({ status: 'CONFIRMED' })
    );
  });

  it('falls back safely and escalates when the LLM is not configured or times out', async () => {
    const { storeId, orderId } = createHarness();
    mocks.classifyCustomerMessage.mockRejectedValue(
      new LLMServiceError('LLM provider is not configured', 'LLM_NOT_CONFIGURED', 503)
    );

    const result = await processCustomerMessage({
      storeId,
      orderId: orderId.toString(),
      message: 'Yes',
    });

    expect(result).toMatchObject({
      intent: 'UNCLEAR',
      reasonCode: 'LLM_NOT_CONFIGURED',
      orderStatus: 'NEEDS_HUMAN_REVIEW',
    });
    expect(result.response).toContain('Store support will review');
  });

  it('does not claim confirmation if the validated status update fails', async () => {
    const { storeId, orderId, messages } = createHarness();
    mocks.classifyCustomerMessage.mockResolvedValue({
      intent: 'CONFIRM',
      confidence: 0.96,
      extractedAddress: null,
      replyLanguage: 'EN',
      questionCategory: 'NONE',
    });
    mocks.updateOrderStatus.mockRejectedValue(
      Object.assign(new Error('Order changed'), {
        statusCode: 409,
        code: 'ORDER_STATUS_CONFLICT',
        isOperational: true,
      })
    );

    await expect(
      processCustomerMessage({
        storeId,
        orderId: orderId.toString(),
        message: 'Yes, I confirm',
      })
    ).rejects.toMatchObject({ code: 'ORDER_STATUS_CONFLICT' });
    expect(messages).toHaveLength(1);
    expect(messages[0].direction).toBe('INBOUND');
  });

  it('does not change terminal order status for conflicting confirmation/cancellation', async () => {
    const { storeId, orderId } = createHarness({ orderStatus: 'CANCELLED' });
    mocks.classifyCustomerMessage.mockResolvedValue({
      intent: 'CONFIRM',
      confidence: 0.96,
      extractedAddress: null,
      replyLanguage: 'EN',
      questionCategory: 'NONE',
    });

    const result = await processCustomerMessage({
      storeId,
      orderId: orderId.toString(),
      message: 'I confirm',
    });

    expect(result).toMatchObject({
      intent: 'UNCLEAR',
      orderStatus: 'CANCELLED',
      escalated: true,
      reasonCode: 'ORDER_STATUS_CONFLICT',
    });
    expect(mocks.updateOrderStatus).not.toHaveBeenCalled();
  });

  it('rejects missing and cross-store orders before persistence or LLM calls', async () => {
    const { storeId, orderId } = createHarness();
    const otherStoreId = objectId();

    await expect(
      processCustomerMessage({
        storeId: otherStoreId,
        orderId: orderId.toString(),
        message: 'Hello',
      })
    ).rejects.toMatchObject({ statusCode: 404, code: 'ORDER_NOT_FOUND' });
    expect(ConversationMessage.create).not.toHaveBeenCalled();
    expect(mocks.classifyCustomerMessage).not.toHaveBeenCalled();
  });

  it('rejects customer associations that do not belong to the authenticated store', async () => {
    const { storeId, orderId } = createHarness({ customerExists: false });

    await expect(
      processCustomerMessage({
        storeId,
        orderId: orderId.toString(),
        message: 'Hello',
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'ORDER_CUSTOMER_NOT_FOUND' });
    expect(ConversationMessage.create).not.toHaveBeenCalled();
  });

  it('uses recent store/order-scoped history and keeps customer data out of the result', async () => {
    const priorMessage = {
      _id: objectId(),
      orderId: objectId(),
      storeId: objectId(),
      direction: 'INBOUND',
      body: 'Earlier question',
      createdAt: new Date(),
    };
    const { storeId, orderId } = createHarness({ initialMessages: [priorMessage] });
    mocks.classifyCustomerMessage.mockResolvedValue({
      intent: 'CLARIFY',
      confidence: 0.9,
      extractedAddress: null,
      replyLanguage: 'EN',
      questionCategory: 'NONE',
    });

    const result = await processCustomerMessage({
      storeId,
      orderId: orderId.toString(),
      message: 'I do not understand',
    });

    expect(ConversationMessage.find).toHaveBeenCalledWith({ orderId, storeId });
    expect(mocks.classifyCustomerMessage.mock.calls[0][0].conversationHistory).toEqual([
      { role: 'CUSTOMER', content: 'Earlier question' },
    ]);
    expect(JSON.stringify(result)).not.toContain('phone');
    expect(JSON.stringify(result)).not.toContain('customerId');
  });

  it.each(['', '   ', 'x'.repeat(2001)])('rejects invalid customer messages', async (message) => {
    const { storeId, orderId } = createHarness();

    await expect(
      processCustomerMessage({ storeId, orderId: orderId.toString(), message })
    ).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_CUSTOMER_MESSAGE' });
    expect(Order.findOne).not.toHaveBeenCalled();
  });
});
