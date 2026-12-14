import { apiClient } from './client';
import type { Order, OrderFilters, OrderListResponse, RiskLevel, VerificationStatus } from '../types/api';

export async function listOrders(filters: OrderFilters = {}): Promise<OrderListResponse> {
  const { data } = await apiClient.get<OrderListResponse>('/orders', { params: filters });
  return data;
}

export async function getOrder(orderId: string): Promise<Order> {
  const { data } = await apiClient.get<{ order: Order }>(`/orders/${encodeURIComponent(orderId)}`);
  return data.order;
}

export async function updateOrderStatus(
  orderId: string,
  status: VerificationStatus
): Promise<Order> {
  const { data } = await apiClient.patch<{ order: Order }>(
    `/orders/${encodeURIComponent(orderId)}/status`,
    { status }
  );
  return data.order;
}

export interface ConversationMessage {
  _id: string;
  direction: 'INBOUND' | 'OUTBOUND';
  channel: 'WHATSAPP_CLOUD' | 'SIMULATOR' | 'API';
  deliveryStatus: 'QUEUED' | 'GENERATED' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED' | 'RECEIVED';
  body: string;
  detectedIntent: string;
  isDemoExample?: boolean;
  citations: Array<{ title?: string; url: string }>;
  createdAt: string;
  updatedAt: string;
}

export async function getOrderConversation(orderId: string): Promise<ConversationMessage[]> {
  const { data } = await apiClient.get<{ orderId: string; messages: ConversationMessage[] }>(
    `/orders/${encodeURIComponent(orderId)}/conversation`
  );
  return data.messages;
}

export interface ConversationWorkflowResult {
  orderId: string;
  intent: string;
  confidence: number;
  response: string;
  citations: Array<{ title?: string; url: string }>;
  orderStatus: VerificationStatus;
  escalated: boolean;
  reasonCode?: string;
}

export async function simulateOrderConversation(
  orderId: string,
  message: string
): Promise<ConversationWorkflowResult> {
  const { data } = await apiClient.post<ConversationWorkflowResult>(
    `/orders/${encodeURIComponent(orderId)}/conversation`,
    { message }
  );
  return data;
}

export interface DashboardSummary {
  total: number;
  statusCounts: Record<VerificationStatus, number>;
  riskCounts: Record<RiskLevel, number>;
  recentOrders: Order[];
}

export async function getDashboardSummary(): Promise<DashboardSummary> {
  const { data } = await apiClient.get<DashboardSummary>('/orders/analytics');
  return data;
}
