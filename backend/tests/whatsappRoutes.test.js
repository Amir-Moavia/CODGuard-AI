import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/app.js';
import { env } from '../src/config/env.js';
import { Customer } from '../src/models/Customer.js';
import { ConversationMessage } from '../src/models/ConversationMessage.js';
import { Order } from '../src/models/Order.js';
import { Store } from '../src/models/Store.js';

const mocks = vi.hoisted(() => ({
  processCustomerMessage: vi.fn(),
}));

vi.mock('../src/services/orderWorkflow.js', async (importOriginal) => ({
  ...(await importOriginal()),
  processCustomerMessage: mocks.processCustomerMessage,
}));

describe('WhatsApp webhook', () => {
  const secret = 'test-meta-app-secret';
  const storeId = new mongoose.Types.ObjectId();
  const customerId = new mongoose.Types.ObjectId();
  const orderId = new mongoose.Types.ObjectId();
  const store = { _id: storeId, whatsappPhoneNumberId: 'phone-number-123' };
  const customer = { _id: customerId, storeId, phoneNormalized: '+923001234567' };
  const order = {
    _id: orderId,
    storeId,
    customerId,
    phoneNormalized: '+923001234567',
    verificationStatus: 'PENDING_VERIFICATION',
  };
  const originalSettings = {
    appSecret: env.WHATSAPP_APP_SECRET,
    configuredPhoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID,
    mode: env.WHATSAPP_MODE,
    accessToken: env.WHATSAPP_ACCESS_TOKEN,
  };

  function sign(rawBody) {
    return `sha256=${crypto.createHmac('sha256', secret).update(rawBody).digest('hex')}`;
  }

  function payload({ phoneNumberId = 'phone-number-123', from = '923001234567' } = {}) {
    return {
      object: 'whatsapp_business_account',
      entry: [{
        changes: [{
          value: {
            metadata: { phone_number_id: phoneNumberId },
            messages: [{ id: 'wamid.test-message-1', from, type: 'text', text: { body: 'Yes, confirm it.' } }],
          },
        }],
      }],
    };
  }

  function send(rawBody, signature = sign(rawBody)) {
    let req = request(app)
      .post('/api/whatsapp/webhook')
      .set('Content-Type', 'application/json');
    if (signature !== null) req = req.set('x-hub-signature-256', signature);
    return req.send(rawBody);
  }

  function setupModels({
    stores = [store],
    customers = [customer],
    orders = [order],
  } = {}) {
    vi.spyOn(ConversationMessage, 'findOne').mockReturnValue({
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue(null),
    });
    vi.spyOn(Store, 'find').mockReturnValue({
      limit: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue(stores) }),
    });
    vi.spyOn(Customer, 'find').mockReturnValue({
      limit: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue(customers) }),
    });
    const orderQuery = {
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue(orders),
    };
    vi.spyOn(Order, 'find').mockReturnValue(orderQuery);
    return { orderQuery };
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    env.WHATSAPP_APP_SECRET = secret;
    env.WHATSAPP_PHONE_NUMBER_ID = '';
    env.WHATSAPP_MODE = 'SIMULATOR';
    env.WHATSAPP_ACCESS_TOKEN = '';
    mocks.processCustomerMessage.mockReset().mockResolvedValue({
      response: 'Acknowledged.',
      intent: 'CONFIRM',
      escalated: false,
    });
    setupModels();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    env.WHATSAPP_APP_SECRET = originalSettings.appSecret;
    env.WHATSAPP_PHONE_NUMBER_ID = originalSettings.configuredPhoneNumberId;
    env.WHATSAPP_MODE = originalSettings.mode;
    env.WHATSAPP_ACCESS_TOKEN = originalSettings.accessToken;
  });

  it('accepts a valid Meta HMAC signature over the exact raw body', async () => {
    const rawBody = JSON.stringify(payload());
    const response = await send(rawBody);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      status: 'processed',
      replyStatus: 'GENERATED_NOT_SENT',
    });
    expect(mocks.processCustomerMessage).toHaveBeenCalledWith({
      storeId,
      orderId,
      message: 'Yes, confirm it.',
      channel: 'WHATSAPP_CLOUD',
      whatsappMessageId: 'wamid.test-message-1',
    });
  });

  it.each([
    ['invalid signature', 'sha256=invalid'],
    ['missing signature', null],
  ])('rejects a %s', async (_label, signature) => {
    const rawBody = JSON.stringify(payload());
    const response = await send(rawBody, signature);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('INVALID_WEBHOOK_SIGNATURE');
    expect(mocks.processCustomerMessage).not.toHaveBeenCalled();
  });

  it('rejects a body modified after its signature was created', async () => {
    const originalBody = JSON.stringify(payload());
    const modifiedBody = originalBody.replace('Yes, confirm it.', 'Cancel it.');
    const response = await send(modifiedBody, sign(originalBody));

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('INVALID_WEBHOOK_SIGNATURE');
    expect(mocks.processCustomerMessage).not.toHaveBeenCalled();
  });

  it('validates formatting whitespace against the original signed bytes', async () => {
    const rawBody = `  ${JSON.stringify(payload(), null, 2)}\n`;
    const response = await send(rawBody);

    expect(response.status).toBe(200);
    expect(mocks.processCustomerMessage).toHaveBeenCalledOnce();
  });

  it('rejects a signed empty request body as invalid JSON', async () => {
    const response = await send('', sign(''));

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_WEBHOOK_PAYLOAD');
    expect(mocks.processCustomerMessage).not.toHaveBeenCalled();
  });

  it('fails closed when signature verification has no configured secret', async () => {
    env.WHATSAPP_APP_SECRET = '';
    const response = await send(JSON.stringify(payload()));

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('WEBHOOK_SIGNATURE_NOT_CONFIGURED');
  });

  it('scopes a sender phone shared across stores to the receiving phone number ID', async () => {
    const { orderQuery } = setupModels({ stores: [store] });
    const response = await send(JSON.stringify(payload()));

    expect(response.status).toBe(200);
    expect(Store.find).toHaveBeenCalledWith({ whatsappPhoneNumberId: 'phone-number-123' });
    expect(Customer.find).toHaveBeenCalledWith({
      storeId,
      phoneNormalized: '+923001234567',
    });
    expect(orderQuery.limit).toHaveBeenCalledWith(2);
  });

  it('rejects an unmapped receiving phone number', async () => {
    setupModels({ stores: [] });
    const response = await send(JSON.stringify(payload({ phoneNumberId: 'unknown-phone' })));

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('WHATSAPP_STORE_NOT_FOUND');
    expect(Customer.find).not.toHaveBeenCalled();
  });

  it('rejects a webhook from a phone number ID different from configured metadata', async () => {
    env.WHATSAPP_PHONE_NUMBER_ID = 'configured-phone';
    const response = await send(JSON.stringify(payload()));

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('WHATSAPP_STORE_NOT_FOUND');
    expect(Store.find).not.toHaveBeenCalled();
  });

  it('rejects an ambiguous store mapping', async () => {
    setupModels({ stores: [store, { ...store, _id: new mongoose.Types.ObjectId() }] });
    const response = await send(JSON.stringify(payload()));

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('WHATSAPP_STORE_AMBIGUOUS');
    expect(Customer.find).not.toHaveBeenCalled();
  });

  it('rejects an unknown customer within the receiving store', async () => {
    setupModels({ customers: [] });
    const response = await send(JSON.stringify(payload()));

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('WHATSAPP_CUSTOMER_NOT_FOUND');
    expect(Order.find).not.toHaveBeenCalled();
  });

  it('rejects a customer with no active order', async () => {
    setupModels({ orders: [] });
    const response = await send(JSON.stringify(payload()));

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('WHATSAPP_ORDER_NOT_FOUND');
    expect(mocks.processCustomerMessage).not.toHaveBeenCalled();
  });

  it('rejects a returned order whose tenant association is inconsistent', async () => {
    setupModels({
      orders: [{ ...order, storeId: new mongoose.Types.ObjectId() }],
    });
    const response = await send(JSON.stringify(payload()));

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('WHATSAPP_ORDER_STORE_MISMATCH');
    expect(mocks.processCustomerMessage).not.toHaveBeenCalled();
  });

  it('rejects multiple active orders instead of choosing the newest', async () => {
    setupModels({ orders: [order, { ...order, _id: new mongoose.Types.ObjectId() }] });
    const response = await send(JSON.stringify(payload()));

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('WHATSAPP_ORDER_AMBIGUOUS');
    expect(mocks.processCustomerMessage).not.toHaveBeenCalled();
  });

  it('deduplicates a previously accepted provider message ID', async () => {
    vi.spyOn(ConversationMessage, 'findOne').mockReturnValue({
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue({ _id: new mongoose.Types.ObjectId() }),
    });
    const response = await send(JSON.stringify(payload()));

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('duplicate');
    expect(mocks.processCustomerMessage).not.toHaveBeenCalled();
  });

  it('does not send outbound WhatsApp messages even in cloud mode', async () => {
    env.WHATSAPP_MODE = 'CLOUD_API';
    env.WHATSAPP_ACCESS_TOKEN = 'test-token';
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const response = await send(JSON.stringify(payload()));

    expect(response.status).toBe(200);
    expect(response.body.replyStatus).toBe('GENERATED_NOT_SENT');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
