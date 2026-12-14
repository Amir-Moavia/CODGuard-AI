import {
  AxiosError,
  AxiosHeaders,
  type AxiosAdapter,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { getCurrentUser, login, register } from '../api/auth';
import { searchKnowledge } from '../api/knowledge';
import { apiClient, resolveApiBaseUrl } from '../api/client';
import {
  getOrder,
  listOrders,
  simulateOrderConversation,
  updateOrderStatus,
} from '../api/orders';
import { createOrder, createOrderListResponse, testCurrentUser } from './fixtures';

function responseData(url = ''): unknown {
  if (url === '/auth/login' || url === '/auth/register') {
    return { token: 'test.jwt', ...testCurrentUser };
  }
  if (url === '/auth/me') return testCurrentUser;
  if (url === '/orders') return createOrderListResponse([createOrder()]);
  if (url?.endsWith('/conversation')) {
    return {
      orderId: '64b000000000000000000001',
      intent: 'QUESTION',
      confidence: 0.9,
      response: 'Delivery information found.',
      citations: [],
      orderStatus: 'AWAITING_REPLY',
      escalated: false,
    };
  }
  if (url?.startsWith('/orders/')) return { order: createOrder() };
  if (url === '/stores/current/knowledge/search') {
    return { results: [{ _id: 'chunk-1', sourceUrl: 'https://store.example', title: 'FAQ', category: 'FAQ', content: 'Returns are accepted.' }] };
  }
  return {};
}

describe('backend API client contracts', () => {
  let adapter: Mock<AxiosAdapter>;
  let originalAdapter: typeof apiClient.defaults.adapter;

  beforeEach(() => {
    localStorage.clear();
    originalAdapter = apiClient.defaults.adapter;
    adapter = vi.fn<AxiosAdapter>(async (config: InternalAxiosRequestConfig) => ({
      data: responseData(config.url),
      status: 200,
      statusText: 'OK',
      headers: new AxiosHeaders(),
      config,
    } satisfies AxiosResponse));
    apiClient.defaults.adapter = adapter;
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
  });

  it('uses a same-origin production default and rejects insecure remote production API URLs', () => {
    expect(resolveApiBaseUrl(undefined, true, 'https://dashboard.example')).toBe('/api');
    expect(resolveApiBaseUrl(undefined, true, 'http://localhost:4173')).toBe('/api');
    expect(resolveApiBaseUrl('https://api.example/api', true, 'https://dashboard.example'))
      .toBe('https://api.example/api');
    expect(() => resolveApiBaseUrl('http://api.example/api', true, 'https://dashboard.example'))
      .toThrow('must use HTTPS in production');
    expect(() => resolveApiBaseUrl('https://user:pass@api.example/api', true, 'https://dashboard.example'))
      .toThrow('must not contain credentials');
    expect(() => resolveApiBaseUrl(undefined, true, 'http://dashboard.example'))
      .toThrow('must use HTTPS');
    expect(() => resolveApiBaseUrl('http://localhost:5000/api', true, 'https://dashboard.example'))
      .toThrow('must use HTTPS');
  });

  it('uses the existing auth endpoints and payload shapes', async () => {
    await login({ email: 'merchant@example.test', password: 'secret123' });
    await register({
      name: 'Demo Merchant',
      email: 'merchant@example.test',
      password: 'secret123',
      storeName: 'Demo Store',
      websiteUrl: 'https://store.example',
    });
    await getCurrentUser();

    expect(adapter.mock.calls.map(([config]) => config.url)).toEqual([
      '/auth/login',
      '/auth/register',
      '/auth/me',
    ]);
    expect(JSON.parse(adapter.mock.calls[0]?.[0].data as string)).toEqual({
      email: 'merchant@example.test',
      password: 'secret123',
    });
    expect(JSON.parse(adapter.mock.calls[1]?.[0].data as string)).toMatchObject({
      name: 'Demo Merchant',
      storeName: 'Demo Store',
      websiteUrl: 'https://store.example',
    });
  });

  it('uses existing order list, detail, status and knowledge-search paths', async () => {
    const orderId = '64b000000000000000000001';
    await listOrders({ status: 'CONFIRMED', riskLevel: 'HIGH', search: 'ORD-1', page: 2, limit: 10 });
    await getOrder(orderId);
    const updated = await updateOrderStatus(orderId, 'CANCELLED');
    await simulateOrderConversation(orderId, 'Do you deliver to Lahore?');
    await searchKnowledge('return period', 'RETURNS');

    expect(adapter.mock.calls.map(([config]) => [config.method, config.url])).toEqual([
      ['get', '/orders'],
      ['get', `/orders/${orderId}`],
      ['patch', `/orders/${orderId}/status`],
      ['post', `/orders/${orderId}/conversation`],
      ['get', '/stores/current/knowledge/search'],
    ]);
    expect(adapter.mock.calls[0]?.[0].params).toEqual({
      status: 'CONFIRMED',
      riskLevel: 'HIGH',
      search: 'ORD-1',
      page: 2,
      limit: 10,
    });
    expect(JSON.parse(adapter.mock.calls[2]?.[0].data as string)).toEqual({ status: 'CANCELLED' });
    expect(JSON.parse(adapter.mock.calls[3]?.[0].data as string)).toEqual({
      message: 'Do you deliver to Lahore?',
    });
    expect(adapter.mock.calls[4]?.[0].params).toEqual({
      q: 'return period',
      category: 'RETURNS',
      limit: 20,
    });
    expect(updated.externalOrderId).toBe('DEMO-ORDER-001');
  });

  it('adds the stored bearer token to protected API requests', async () => {
    localStorage.setItem('codguard.accessToken', 'safe-test-token');
    await apiClient.get('/auth/me');

    expect(adapter.mock.calls[0]?.[0].headers.Authorization).toBe('Bearer safe-test-token');
  });

  it('clears expired tokens and notifies the auth provider on a protected 401', async () => {
    const config = {
      headers: new AxiosHeaders(),
      method: 'get',
      url: '/auth/me',
    } as InternalAxiosRequestConfig;
    const response: AxiosResponse = {
      data: { error: { code: 'UNAUTHORIZED', message: 'Invalid or expired authentication token' } },
      status: 401,
      statusText: 'Unauthorized',
      headers: new AxiosHeaders(),
      config,
    };
    const unauthorizedAdapter: AxiosAdapter = async (requestConfig) => {
      throw new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', requestConfig, undefined, response);
    };
    apiClient.defaults.adapter = unauthorizedAdapter;
    localStorage.setItem('codguard.accessToken', 'expired-token');
    const listener = vi.fn();
    window.addEventListener('codguard:unauthorized', listener);

    await expect(apiClient.get('/auth/me')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      status: 401,
    });

    expect(localStorage.getItem('codguard.accessToken')).toBeNull();
    expect(listener).toHaveBeenCalledOnce();
    window.removeEventListener('codguard:unauthorized', listener);
  });
});
