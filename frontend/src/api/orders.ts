import { apiClient } from './client';
import type { Order, OrderFilters, OrderListResponse, VerificationStatus } from '../types/api';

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
