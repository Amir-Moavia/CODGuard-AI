import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { listOrders } from '../api/orders';
import { DashboardPage } from '../pages/DashboardPage';
import { createOrder, createOrderListResponse } from './fixtures';

vi.mock('../api/orders', () => ({
  listOrders: vi.fn(),
  getOrder: vi.fn(),
  updateOrderStatus: vi.fn(),
}));

describe('dashboard metrics', () => {
  beforeEach(() => {
    vi.mocked(listOrders).mockReset();
  });

  it('derives KPI cards, charts, and recent orders from backend counts', async () => {
    const statusCounts: Record<string, number> = {
      PENDING_VERIFICATION: 8,
      AWAITING_REPLY: 5,
      CLARIFICATION_NEEDED: 3,
      CONFIRMED: 16,
      CANCELLED: 4,
      RTO: 2,
      UNREACHABLE: 1,
      NEEDS_HUMAN_REVIEW: 3,
    };
    const riskCounts = { LOW: 22, MEDIUM: 14, HIGH: 6 };
    vi.mocked(listOrders).mockImplementation(async (filters = {}) => {
      if (filters.status) {
        return createOrderListResponse([], 1, statusCounts[filters.status] ?? 0, filters.limit);
      }
      if (filters.riskLevel) {
        return createOrderListResponse([], 1, riskCounts[filters.riskLevel], filters.limit);
      }
      if (filters.limit === 6) {
        return createOrderListResponse([createOrder()], 1, 42, 6);
      }
      return createOrderListResponse([], 1, 42, filters.limit);
    });

    render(<MemoryRouter><DashboardPage /></MemoryRouter>);

    const metricSection = await screen.findByLabelText('Order metrics');
    const totalMetric = within(metricSection).getByText('Total orders');
    expect(within(totalMetric.parentElement!).getByText('42')).toBeInTheDocument();
    expect(within(within(metricSection).getByText('Pending verification').parentElement!).getByText('8')).toBeInTheDocument();
    expect(within(within(metricSection).getByText('Confirmed').parentElement!).getByText('16')).toBeInTheDocument();
    expect(within(within(metricSection).getByText('Cancelled').parentElement!).getByText('4')).toBeInTheDocument();
    expect(within(within(metricSection).getByText('High risk').parentElement!).getByText('6')).toBeInTheDocument();
    expect(screen.getByText('Recorded RTO orders').previousElementSibling).toHaveTextContent('2');
    expect(await screen.findByText('DEMO-ORDER-001')).toBeInTheDocument();
    expect(listOrders).toHaveBeenCalledWith({
      status: 'PENDING_VERIFICATION',
      page: 1,
      limit: 1,
    });
    expect(listOrders).toHaveBeenCalledWith({ riskLevel: 'HIGH', page: 1, limit: 1 });
  });
});
