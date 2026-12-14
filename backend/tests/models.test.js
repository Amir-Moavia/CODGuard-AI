import { describe, it, expect, vi } from 'vitest';
import mongoose from 'mongoose';
import { User } from '../src/models/User.js';
import { Store } from '../src/models/Store.js';
import { Customer } from '../src/models/Customer.js';
import { Order } from '../src/models/Order.js';
import { KnowledgeChunk } from '../src/models/KnowledgeChunk.js';
import { ConversationMessage } from '../src/models/ConversationMessage.js';
import { errorHandler } from '../src/middleware/errorHandler.js';

describe('Mongoose Models Schema Validation & Indexes', () => {
  const fakeId = new mongoose.Types.ObjectId();

  it('User model validates required fields', async () => {
    const invalid = new User({});
    await expect(invalid.validate()).rejects.toMatchObject({ name: 'ValidationError' });

    const valid = new User({
      name: 'Ayesha Khan',
      email: 'ayesha@store.pk',
      passwordHash: 'hashed_pw',
    });
    await expect(valid.validate()).resolves.toBeUndefined();
    expect(valid.role).toBe('MERCHANT');
  });

  it('Store model sets default settings and enforces unique ownerId index', async () => {
    const store = new Store({ ownerId: fakeId, name: 'Lahore Threads' });
    await expect(store.validate()).resolves.toBeUndefined();
    expect(store.settings.highValueThresholdPKR).toBe(15000);
    expect(store.settings.whatsappMode).toBe('SIMULATOR');

    const ownerIndex = Store.schema.indexes().find(([fields]) => fields.ownerId === 1);
    expect(ownerIndex).toBeDefined();
    expect(ownerIndex[1].unique).toBe(true);
  });

  it('Customer model validates storeId and phoneNormalized with unique compound index', async () => {
    const customer = new Customer({ storeId: fakeId, phoneNormalized: '+923001234567' });
    await expect(customer.validate()).resolves.toBeUndefined();
    expect(customer.totalOrders).toBe(0);

    const custIndex = Customer.schema
      .indexes()
      .find(([fields]) => fields.storeId === 1 && fields.phoneNormalized === 1);
    expect(custIndex).toBeDefined();
    expect(custIndex[1].unique).toBe(true);
  });

  it('Order model validates COD fields and enforces unique { storeId, externalOrderId } index', async () => {
    const order = new Order({
      storeId: fakeId,
      externalOrderId: 'PK-1001',
      customerName: 'Bilal Ahmed',
      phoneRaw: '03001234567',
      phoneNormalized: '+923001234567',
      shippingAddress: { raw: 'House 10, Street 4, DHA Phase 6, Lahore' },
      items: [{ name: 'Kurta', quantity: 1, pricePKR: 3500 }],
      totalAmountPKR: 3500,
    });
    await expect(order.validate()).resolves.toBeUndefined();
    expect(order.verificationStatus).toBe('PENDING_VERIFICATION');
    expect(order.riskAssessment.level).toBe('LOW');
    expect(order.rtoCountedAt).toBeNull();

    const rtoOrder = new Order({
      storeId: fakeId,
      externalOrderId: 'PK-1002',
      customerName: 'Bilal Ahmed',
      phoneRaw: '03001234567',
      phoneNormalized: '+923001234567',
      shippingAddress: { raw: 'House 10, Street 4, DHA Phase 6, Lahore' },
      items: [{ name: 'Kurta', quantity: 1, pricePKR: 3500 }],
      totalAmountPKR: 3500,
      verificationStatus: 'RTO',
    });
    await expect(rtoOrder.validate()).resolves.toBeUndefined();
    expect(rtoOrder.verificationStatus).toBe('RTO');

    const dupOrderIndex = Order.schema
      .indexes()
      .find(([fields]) => fields.storeId === 1 && fields.externalOrderId === 1);
    expect(dupOrderIndex).toBeDefined();
    expect(dupOrderIndex[1].unique).toBe(true);
  });

  it('KnowledgeChunk model requires storeId, sourceUrl, and content', async () => {
    const chunk = new KnowledgeChunk({
      storeId: fakeId,
      sourceUrl: 'https://example.pk/pages/returns',
      category: 'RETURNS',
      content: '7-day easy exchange policy.',
    });
    await expect(chunk.validate()).resolves.toBeUndefined();
  });

  it('ConversationMessage model validates direction and body', async () => {
    const msg = new ConversationMessage({
      orderId: fakeId,
      storeId: fakeId,
      direction: 'OUTBOUND',
      body: 'Please confirm your COD order #PK-1001.',
    });
    await expect(msg.validate()).resolves.toBeUndefined();
    expect(msg.channel).toBe('SIMULATOR');
    expect(msg.deliveryStatus).toBe('GENERATED');
    expect(msg.isDemoExample).toBe(false);

    const inboundApiMessage = new ConversationMessage({
      orderId: fakeId,
      storeId: fakeId,
      direction: 'INBOUND',
      channel: 'API',
      deliveryStatus: 'RECEIVED',
      body: 'Please confirm my order.',
    });
    await expect(inboundApiMessage.validate()).resolves.toBeUndefined();
    expect(inboundApiMessage.channel).toBe('API');
    expect(inboundApiMessage.deliveryStatus).toBe('RECEIVED');

    const generatedApiReply = new ConversationMessage({
      orderId: fakeId,
      storeId: fakeId,
      direction: 'OUTBOUND',
      channel: 'API',
      deliveryStatus: 'GENERATED',
      body: 'Your order has been confirmed.',
      isDemoExample: true,
    });
    await expect(generatedApiReply.validate()).resolves.toBeUndefined();
    expect(generatedApiReply.isDemoExample).toBe(true);
  });

  it('errorHandler maps Mongo duplicate-key (11000) to 409 DUPLICATE_KEY', () => {
    const res = {
      statusCode: 200,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
      },
    };

    errorHandler({ code: 11000, message: 'E11000 duplicate key error' }, {}, res, vi.fn());
    expect(res.statusCode).toBe(409);
    expect(res.body.error.code).toBe('DUPLICATE_KEY');
  });
});
