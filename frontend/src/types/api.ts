export type VerificationStatus =
  | 'PENDING_VERIFICATION'
  | 'AWAITING_REPLY'
  | 'CLARIFICATION_NEEDED'
  | 'CONFIRMED'
  | 'CANCELLED'
  | 'RTO'
  | 'UNREACHABLE'
  | 'NEEDS_HUMAN_REVIEW';

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH';

export interface User {
  id: string;
  name: string;
  email: string;
  role: 'MERCHANT' | 'ADMIN';
  storeId: string | null;
  isDemo?: boolean;
}

export interface StoreSettings {
  highValueThresholdPKR?: number;
  duplicateWindowHours?: number;
  maxFollowUps?: number;
  followUpIntervalMinutes?: number;
  whatsappMode?: 'SIMULATOR' | 'CLOUD_API';
}

export interface Store {
  _id: string;
  ownerId?: string;
  name: string;
  websiteUrl: string;
  domain: string;
  whatsappPhoneNumberId?: string;
  crawlStatus?: 'IDLE' | 'MAPPING' | 'CRAWLING' | 'COMPLETED' | 'FAILED';
  lastCrawlJobId?: string;
  lastCrawledAt?: string | null;
  isDemo?: boolean;
  settings?: StoreSettings;
}

export interface AuthResponse {
  token: string;
  user: User;
  store: Store | null;
}

export interface CurrentUserResponse {
  user: User;
  store: Store | null;
}

export interface CustomerSummary {
  _id: string;
  name: string;
  phoneNormalized: string;
  totalOrders: number;
  confirmedOrders: number;
  cancelledOrders: number;
  rtoCount: number;
  lastOrderAt?: string;
}

export interface OrderItem {
  name: string;
  sku?: string;
  quantity: number;
  pricePKR: number;
}

export interface Order {
  _id: string;
  storeId: string;
  customerId: string | CustomerSummary | null;
  externalOrderId: string;
  customerName: string;
  phoneRaw: string;
  phoneNormalized: string;
  shippingAddress: {
    raw: string;
    city: string;
    area: string;
    streetOrLandmark: string;
    isComplete: boolean;
    missingFields: string[];
  };
  items: OrderItem[];
  totalAmountPKR: number;
  riskAssessment: {
    score: number;
    level: RiskLevel;
    reasons: Array<{ code: string; message: string; points: number }>;
    isDuplicate: boolean;
    duplicateOfOrderId: string | null;
    recommendedAction?: string;
  };
  verificationStatus: VerificationStatus;
  followUpCount: number;
  nextFollowUpAt?: string | null;
  auditLog: Array<{
    action: string;
    actor: string;
    note: string;
    timestamp: string;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface OrderListResponse {
  orders: Order[];
  pagination: Pagination;
}

export interface OrderFilters {
  status?: VerificationStatus;
  riskLevel?: RiskLevel;
  search?: string;
  page?: number;
  limit?: number;
}

export interface KnowledgeChunk {
  _id: string;
  sourceUrl: string;
  title: string;
  category: 'DELIVERY' | 'RETURNS' | 'FAQ' | 'PRODUCT' | 'GENERAL';
  content: string;
  scrapedAt?: string;
}
