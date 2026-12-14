import crypto from 'node:crypto';
import express from 'express';
import { Router } from 'express';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';
import { Customer } from '../models/Customer.js';
import { ConversationMessage } from '../models/ConversationMessage.js';
import { Order } from '../models/Order.js';
import { Store } from '../models/Store.js';
import { normalizePakistaniPhoneNumber } from '../utils/phoneNormalizer.js';
import { processCustomerMessage } from '../services/orderWorkflow.js';

const router = Router();
const ACTIVE_ORDER_STATUSES = [
  'PENDING_VERIFICATION',
  'AWAITING_REPLY',
  'CLARIFICATION_NEEDED',
];

router.use('/webhook', express.raw({ type: 'application/json', limit: '1mb' }));

router.get('/webhook', (req, res) => {
  if (
    req.query['hub.mode'] === 'subscribe' &&
    env.WHATSAPP_VERIFY_TOKEN &&
    req.query['hub.verify_token'] === env.WHATSAPP_VERIFY_TOKEN
  ) {
    return res.type('text/plain').send(req.query['hub.challenge'] ?? '');
  }
  return res.status(403).send('Forbidden');
});

router.post('/webhook', async (req, res, next) => {
  try {
    if (!env.WHATSAPP_APP_SECRET) {
      throw new AppError(
        'WhatsApp webhook signature verification is not configured',
        503,
        'WEBHOOK_SIGNATURE_NOT_CONFIGURED'
      );
    }

    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const signature = req.headers['x-hub-signature-256'];
    const expected = `sha256=${crypto
      .createHmac('sha256', env.WHATSAPP_APP_SECRET)
      .update(rawBody)
      .digest('hex')}`;
    if (
      typeof signature !== 'string' ||
      !/^sha256=[a-f\d]{64}$/.test(signature) ||
      signature.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
    ) {
      throw new AppError('Invalid WhatsApp webhook signature', 403, 'INVALID_WEBHOOK_SIGNATURE');
    }

    let payload;
    try {
      payload = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new AppError('WhatsApp webhook body must be valid JSON', 400, 'INVALID_WEBHOOK_PAYLOAD');
    }

    const entry = payload?.entry?.[0];
    const change = entry?.changes?.[0]?.value;
    const message = change?.messages?.[0];
    if (!message?.from || message.type !== 'text' || !message.text?.body) {
      return res.json({ status: 'ignored' });
    }
    if (typeof message.id !== 'string' || !message.id) {
      throw new AppError('WhatsApp message has no provider message ID', 400, 'WHATSAPP_MESSAGE_ID_MISSING');
    }

    const duplicate = await ConversationMessage.findOne({ whatsappMessageId: message.id }).select('_id').lean();
    if (duplicate) return res.json({ status: 'duplicate' });

    const phoneNumberId = change?.metadata?.phone_number_id;
    if (typeof phoneNumberId !== 'string' || !phoneNumberId.trim()) {
      throw new AppError('WhatsApp webhook has no receiving phone number ID', 400, 'WHATSAPP_STORE_UNRESOLVED');
    }
    if (env.WHATSAPP_PHONE_NUMBER_ID && phoneNumberId !== env.WHATSAPP_PHONE_NUMBER_ID) {
      throw new AppError('WhatsApp webhook phone number is not configured', 404, 'WHATSAPP_STORE_NOT_FOUND');
    }

    const stores = await Store.find({ whatsappPhoneNumberId: phoneNumberId }).limit(2).lean();
    if (stores.length !== 1) {
      throw new AppError(
        stores.length ? 'WhatsApp phone number is mapped to multiple stores' : 'WhatsApp store is not configured',
        stores.length ? 409 : 404,
        stores.length ? 'WHATSAPP_STORE_AMBIGUOUS' : 'WHATSAPP_STORE_NOT_FOUND'
      );
    }
    const store = stores[0];

    let phone;
    try {
      phone = normalizePakistaniPhoneNumber(message.from);
    } catch {
      throw new AppError('WhatsApp sender phone number is invalid', 400, 'INVALID_CUSTOMER_PHONE');
    }

    const customers = await Customer.find({ storeId: store._id, phoneNormalized: phone }).limit(2).lean();
    if (!customers.length) {
      throw new AppError('Customer is not registered with this store', 404, 'WHATSAPP_CUSTOMER_NOT_FOUND');
    }
    if (customers.length !== 1) {
      throw new AppError('Customer phone is ambiguous within this store', 409, 'WHATSAPP_CUSTOMER_AMBIGUOUS');
    }
    const customer = customers[0];
    if (
      customer.storeId?.toString() !== store._id.toString() ||
      customer.phoneNormalized !== phone
    ) {
      throw new AppError('Customer association does not match the receiving store', 409, 'WHATSAPP_CUSTOMER_STORE_MISMATCH');
    }

    const orders = await Order.find({
      storeId: store._id,
      customerId: customer._id,
      phoneNormalized: phone,
      verificationStatus: { $in: ACTIVE_ORDER_STATUSES },
    })
      .sort({ createdAt: -1 })
      .limit(2)
      .lean();
    if (!orders.length) {
      throw new AppError('No active order is associated with this customer', 404, 'WHATSAPP_ORDER_NOT_FOUND');
    }
    if (orders.length !== 1) {
      throw new AppError('Customer has multiple active orders; manual selection is required', 409, 'WHATSAPP_ORDER_AMBIGUOUS');
    }
    const order = orders[0];
    if (
      order.storeId?.toString() !== store._id.toString() ||
      order.customerId?.toString() !== customer._id.toString() ||
      order.phoneNormalized !== phone
    ) {
      throw new AppError('Order association does not match the receiving customer and store', 409, 'WHATSAPP_ORDER_STORE_MISMATCH');
    }

    let result;
    try {
      result = await processCustomerMessage({
        storeId: store._id,
        orderId: order._id,
        message: message.text.body,
        channel: 'WHATSAPP_CLOUD',
        whatsappMessageId: message.id,
      });
    } catch (error) {
      if (error?.code !== 11000) throw error;
      const replay = await ConversationMessage.findOne({ whatsappMessageId: message.id }).select('_id').lean();
      if (!replay) throw error;
      return res.json({ status: 'duplicate' });
    }

    return res.json({
      status: 'processed',
      messageStatus: 'RECEIVED',
      replyStatus: 'GENERATED_NOT_SENT',
      intent: result.intent,
      escalated: result.escalated,
    });
  } catch (error) {
    return next(error);
  }
});

export default router;
