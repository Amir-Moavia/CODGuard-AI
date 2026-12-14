import mongoose from 'mongoose';
import { env, isLocalDemoMongoUri } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';
import { ConversationMessage } from '../models/ConversationMessage.js';
import { KnowledgeChunk } from '../models/KnowledgeChunk.js';
import { Order } from '../models/Order.js';
import { seedDemoOrders } from './orderService.js';

const DEMO_KNOWLEDGE = [
  {
    sourceUrl: 'https://demo.codguard.ai/policies/delivery',
    title: 'Demo delivery policy',
    category: 'DELIVERY',
    content: 'CODGuard Demo Store delivers within Lahore, Karachi, Islamabad, Rawalpindi, Faisalabad, Peshawar, and selected nearby areas. Standard delivery usually takes 2-4 working days. Delivery fees are PKR 250 for standard orders and free for orders of PKR 5,000 or more.',
  },
  {
    sourceUrl: 'https://demo.codguard.ai/policies/returns',
    title: 'Demo return policy',
    category: 'RETURNS',
    content: 'Customers may request a return within 7 days of delivery for unused, undamaged items with original packaging. Return requests must be submitted through store support before shipping the item back.',
  },
  {
    sourceUrl: 'https://demo.codguard.ai/help/faq',
    title: 'Demo shopping FAQ',
    category: 'FAQ',
    content: 'Cash on delivery is accepted in supported cities. Customers should keep a valid phone number and complete delivery address ready for verification. CODGuard Demo Store will never request card or account details over chat.',
  },
  {
    sourceUrl: 'https://demo.codguard.ai/products/catalog',
    title: 'Demo product catalog',
    category: 'PRODUCT',
    content: 'The demonstration catalog includes apparel, footwear, accessories, and gift items. Product availability and delivery eligibility are confirmed during order verification.',
  },
];

export async function ensureDemoData({ storeId } = {}) {
  if (env.NODE_ENV === 'production') {
    throw new AppError('Automatic demo seeding is prohibited in production', 403, 'DEMO_PRODUCTION_SEED_DISABLED');
  }
  if (env.DEMO_MODE !== 'true') {
    throw new AppError('Demo mode is not enabled', 404, 'DEMO_NOT_AVAILABLE');
  }
  if (!isLocalDemoMongoUri(env.MONGO_URI)) {
    throw new AppError(
      'Demo data requires the isolated local codguard_demo database',
      403,
      'DEMO_DATABASE_NOT_ISOLATED'
    );
  }
  if (!mongoose.isValidObjectId(storeId)) {
    throw new AppError('Demo storeId is invalid', 400, 'INVALID_DEMO_STORE');
  }

  const validatedStoreId = new mongoose.Types.ObjectId(storeId.toString());
  const ordersResult = await seedDemoOrders({ storeId: validatedStoreId });

  for (const chunk of DEMO_KNOWLEDGE) {
    await KnowledgeChunk.updateOne(
      { storeId: validatedStoreId, sourceUrl: chunk.sourceUrl, title: chunk.title },
      { $set: { storeId: validatedStoreId, scrapedAt: new Date(), ...chunk } },
      { upsert: true }
    );
  }

  const sampleOrders = await Order.find({ storeId: validatedStoreId })
    .sort({ externalOrderId: 1 })
    .limit(4)
    .select('_id')
    .lean();

  const sampleConversations = [
    ['Do you offer delivery in Lahore?', 'Yes. CODGuard Demo Store offers delivery in Lahore, usually within 2-4 working days.'],
    ['What is your return policy?', 'Unused, undamaged items with original packaging may be returned within 7 days of delivery.'],
    ['How long does delivery take?', 'Standard delivery usually takes 2-4 working days in supported cities.'],
    ['Do you have a store in my village?', 'I could not verify that location from the available demo store knowledge. Store support can confirm it for you.'],
  ];

  for (let index = 0; index < sampleOrders.length; index += 1) {
    const [inboundBody, outboundBody] = sampleConversations[index];
    const orderId = sampleOrders[index]._id;
    const existing = await ConversationMessage.findOne({ orderId, storeId: validatedStoreId, body: inboundBody }).select('_id').lean();
    if (!existing) {
      await ConversationMessage.create([
        {
          orderId,
          storeId: validatedStoreId,
          direction: 'INBOUND',
          channel: 'API',
          deliveryStatus: 'RECEIVED',
          body: inboundBody,
          detectedIntent: index === 3 ? 'UNCERTAIN' : ['DELIVERY_POLICY', 'RETURN_POLICY', 'DELIVERY_POLICY', 'UNCERTAIN'][index],
          isDemoExample: true,
        },
        {
          orderId,
          storeId: validatedStoreId,
          direction: 'OUTBOUND',
          channel: 'API',
          deliveryStatus: 'GENERATED',
          body: outboundBody,
          detectedIntent: index === 3 ? 'UNCERTAIN' : ['DELIVERY_POLICY', 'RETURN_POLICY', 'DELIVERY_POLICY', 'UNCERTAIN'][index],
          isDemoExample: true,
          citations: index === 3 ? [] : [{ title: DEMO_KNOWLEDGE[index === 1 ? 1 : 0].title, url: DEMO_KNOWLEDGE[index === 1 ? 1 : 0].sourceUrl }],
        },
      ]);
    } else {
      await ConversationMessage.updateMany(
        {
          orderId,
          storeId: validatedStoreId,
          $or: [
            { direction: 'INBOUND', body: inboundBody },
            { direction: 'OUTBOUND', body: outboundBody },
          ],
        },
        { $set: { isDemoExample: true } }
      );
    }
  }

  return { ...ordersResult, knowledgeChunks: DEMO_KNOWLEDGE.length };
}
