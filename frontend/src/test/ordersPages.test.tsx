import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getOrder,
  getOrderConversation,
  listOrders,
  simulateOrderConversation,
  updateOrderStatus,
} from '../api/orders';
import { OrderDetailPage } from '../pages/OrderDetailPage';
import { OrdersPage } from '../pages/OrdersPage';
import { createOrder, createOrderListResponse } from './fixtures';

vi.mock('../api/orders', () => ({
  listOrders: vi.fn(),
  getOrder: vi.fn(),
  getOrderConversation: vi.fn(),
  simulateOrderConversation: vi.fn(),
  updateOrderStatus: vi.fn(),
}));

describe('orders page and order details', () => {
  beforeEach(() => {
    vi.mocked(listOrders).mockReset();
    vi.mocked(getOrder).mockReset();
    vi.mocked(getOrderConversation).mockReset();
    vi.mocked(simulateOrderConversation).mockReset();
    vi.mocked(updateOrderStatus).mockReset();
  });

  function renderOrders(path = '/orders') {
    return render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/orders" element={<OrdersPage />} />
          <Route path="/orders/:orderId" element={<OrderDetailPage />} />
        </Routes>
      </MemoryRouter>
    );
  }

  it('loads orders and applies status, risk, search, and server pagination filters', async () => {
    const user = userEvent.setup();
    vi.mocked(listOrders)
      .mockResolvedValueOnce(createOrderListResponse([createOrder()], 1, 21, 20))
      .mockResolvedValueOnce(createOrderListResponse([createOrder()], 1, 21, 20))
      .mockResolvedValueOnce(createOrderListResponse([createOrder()], 1, 21, 20))
      .mockResolvedValueOnce(createOrderListResponse([createOrder()], 1, 21, 20))
      .mockResolvedValueOnce(createOrderListResponse([createOrder({ _id: '64b000000000000000000002' })], 2, 21, 20));

    renderOrders();
    expect(await screen.findByText('DEMO-ORDER-001')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Filter by verification status'), 'CONFIRMED');
    await waitFor(() => expect(listOrders).toHaveBeenLastCalledWith({
      status: 'CONFIRMED',
      riskLevel: undefined,
      search: undefined,
      page: 1,
      limit: 20,
    }));

    await user.selectOptions(screen.getByLabelText('Filter by risk level'), 'HIGH');
    await waitFor(() => expect(listOrders).toHaveBeenLastCalledWith(expect.objectContaining({
      status: 'CONFIRMED',
      riskLevel: 'HIGH',
      page: 1,
    })));

    await user.type(screen.getByLabelText('Search orders'), 'COD-42');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(listOrders).toHaveBeenLastCalledWith(expect.objectContaining({
      search: 'COD-42',
      status: 'CONFIRMED',
      riskLevel: 'HIGH',
      page: 1,
    })));

    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(listOrders).toHaveBeenLastCalledWith(expect.objectContaining({
      page: 2,
      status: 'CONFIRMED',
      riskLevel: 'HIGH',
      search: 'COD-42',
    })));
  });

  it('shows loading, empty, and recoverable error states', async () => {
    let resolveList: ((value: ReturnType<typeof createOrderListResponse>) => void) | undefined;
    vi.mocked(listOrders).mockImplementationOnce(
      () => new Promise((resolve) => { resolveList = resolve; })
    );
    renderOrders();
    expect(screen.getByText('Loading orders…')).toBeInTheDocument();
    resolveList?.(createOrderListResponse());
    expect(await screen.findByText('No orders yet')).toBeInTheDocument();

    vi.mocked(listOrders).mockRejectedValueOnce(new Error('Orders service unavailable'));
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Orders service unavailable');
    vi.mocked(listOrders).mockResolvedValueOnce(createOrderListResponse());
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No orders yet')).toBeInTheDocument();
  });

  it('loads order details, risk reasons, audit history, and confirms using the supported status endpoint', async () => {
    const user = userEvent.setup();
    const order = createOrder({
      riskAssessment: {
        score: 82,
        level: 'HIGH',
        reasons: [{ code: 'HIGH_VALUE_COD', message: 'Amount is above the configured threshold.', points: 30 }],
        isDuplicate: false,
        duplicateOfOrderId: null,
        recommendedAction: 'Pause dispatch and manually verify the order details with the customer.',
      },
    });
    vi.mocked(getOrder).mockResolvedValue(order);
    vi.mocked(getOrderConversation).mockResolvedValue([{
      _id: 'demo-example-message',
      direction: 'OUTBOUND',
      channel: 'API',
      deliveryStatus: 'GENERATED',
      body: 'Standard delivery takes 2-4 working days.',
      detectedIntent: 'DELIVERY_POLICY',
      isDemoExample: true,
      citations: [{ title: 'Delivery Policy', url: 'https://demo.codguard.ai/policies/delivery' }],
      createdAt: '2026-01-05T10:00:00.000Z',
      updatedAt: '2026-01-05T10:00:00.000Z',
    }]);
    vi.mocked(updateOrderStatus).mockResolvedValue({
      ...order,
      verificationStatus: 'CONFIRMED',
    });

    renderOrders(`/orders/${order._id}`);
    expect(await screen.findByRole('heading', { name: 'DEMO-ORDER-001' })).toBeInTheDocument();
    expect(screen.getByText('Test Customer')).toBeInTheDocument();
    expect(screen.getByText('Amount is above the configured threshold.')).toBeInTheDocument();
    expect(screen.getByText('Pause dispatch and manually verify the order details with the customer.')).toBeInTheDocument();
    expect(screen.getByText('Order Created')).toBeInTheDocument();
    expect(screen.getByText('Preconfigured demo example')).toBeInTheDocument();
    expect(screen.getByText('Standard delivery takes 2-4 working days.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Delivery Policy' })).toHaveAttribute(
      'href',
      'https://demo.codguard.ai/policies/delivery'
    );

    await user.click(screen.getByRole('button', { name: 'Confirm order' }));
    await waitFor(() => expect(updateOrderStatus).toHaveBeenCalledWith(order._id, 'CONFIRMED'));
    expect(await screen.findByRole('status')).toHaveTextContent('confirmed');
  });

  it('surfaces an unavailable order without inventing order data', async () => {
    vi.mocked(getOrder).mockRejectedValue(new Error('Order not found'));
    renderOrders('/orders/not-found');
    expect(await screen.findByRole('alert')).toHaveTextContent('Order not found');
  });

  it('runs the existing AI workflow only after an explicit customer-message simulation', async () => {
    const user = userEvent.setup();
    const order = createOrder();
    const escalatedOrder = { ...order, verificationStatus: 'NEEDS_HUMAN_REVIEW' as const };
    vi.mocked(getOrder)
      .mockResolvedValueOnce(order)
      .mockResolvedValueOnce(escalatedOrder);
    vi.mocked(getOrderConversation)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          _id: 'simulated-inbound',
          direction: 'INBOUND',
          channel: 'API',
          deliveryStatus: 'RECEIVED',
          body: 'Do you deliver to my village?',
          detectedIntent: 'QUESTION',
          citations: [],
          createdAt: '2026-01-05T10:00:00.000Z',
          updatedAt: '2026-01-05T10:00:00.000Z',
        },
        {
          _id: 'simulated-reply',
          direction: 'OUTBOUND',
          channel: 'API',
          deliveryStatus: 'GENERATED',
          body: 'I could not verify that from available store knowledge.',
          detectedIntent: 'QUESTION',
          citations: [],
          createdAt: '2026-01-05T10:00:01.000Z',
          updatedAt: '2026-01-05T10:00:01.000Z',
        },
      ]);
    vi.mocked(simulateOrderConversation).mockResolvedValue({
      orderId: order._id,
      intent: 'QUESTION',
      confidence: 0.99,
      response: 'I could not verify that from available store knowledge.',
      citations: [],
      orderStatus: 'NEEDS_HUMAN_REVIEW',
      escalated: true,
      reasonCode: 'KNOWLEDGE_NOT_FOUND',
    });

    renderOrders(`/orders/${order._id}`);
    await screen.findByRole('heading', { name: order.externalOrderId });
    await user.type(
      screen.getByLabelText('Simulate a customer message'),
      'Do you deliver to my village?'
    );
    await user.click(screen.getByRole('button', { name: 'Run conversation' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'The workflow escalated this message for human review. No reply was sent.'
    );
    expect(simulateOrderConversation).toHaveBeenCalledWith(
      order._id,
      'Do you deliver to my village?'
    );
    expect(await screen.findByText('I could not verify that from available store knowledge.')).toBeInTheDocument();
    expect(await screen.findByText('This order is escalated for human review.')).toBeInTheDocument();
  });
});
