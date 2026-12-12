import type { Order } from '../types/api';

export function createOrder(overrides: Partial<Order> = {}): Order {
  return {
    _id: '64b000000000000000000001',
    storeId: '64b000000000000000000010',
    customerId: null,
    externalOrderId: 'DEMO-ORDER-001',
    customerName: 'Test Customer',
    phoneRaw: '03001234567',
    phoneNormalized: '+923001234567',
    shippingAddress: {
      raw: 'House 10, Street 2, Lahore',
      city: 'Lahore',
      area: '',
      streetOrLandmark: '',
      isComplete: true,
      missingFields: [],
    },
    items: [{ name: 'Cotton shirt', sku: 'SHIRT-1', quantity: 2, pricePKR: 2500 }],
    totalAmountPKR: 5000,
    riskAssessment: {
      score: 18,
      level: 'LOW',
      reasons: [{ code: 'NEW_CUSTOMER', message: 'First order for this customer.', points: 18 }],
      isDuplicate: false,
      duplicateOfOrderId: null,
    },
    verificationStatus: 'PENDING_VERIFICATION',
    followUpCount: 0,
    nextFollowUpAt: null,
    auditLog: [{
      action: 'ORDER_CREATED',
      actor: 'MERCHANT',
      note: 'Order created via API',
      timestamp: '2026-01-05T10:00:00.000Z',
    }],
    createdAt: '2026-01-05T10:00:00.000Z',
    updatedAt: '2026-01-05T10:00:00.000Z',
    ...overrides,
  };
}

export function createOrderListResponse(
  orders: Order[] = [],
  page = 1,
  total = orders.length,
  limit = 20
) {
  const totalPages = Math.ceil(total / limit);
  return {
    orders,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
}

export const testUser = {
  id: '64b000000000000000000020',
  name: 'Demo Merchant',
  email: 'merchant@example.test',
  role: 'MERCHANT' as const,
  storeId: '64b000000000000000000010',
};

export const testStore = {
  _id: '64b000000000000000000010',
  ownerId: testUser.id,
  name: 'Demo Store',
  websiteUrl: 'https://store.example',
  domain: 'store.example',
  crawlStatus: 'COMPLETED' as const,
  lastCrawlJobId: 'crawl-test-01',
  lastCrawledAt: '2026-01-04T10:00:00.000Z',
  settings: {
    highValueThresholdPKR: 15000,
    duplicateWindowHours: 24,
    maxFollowUps: 2,
    followUpIntervalMinutes: 30,
    whatsappMode: 'SIMULATOR' as const,
  },
};

export const testCurrentUser = { user: testUser, store: testStore };
