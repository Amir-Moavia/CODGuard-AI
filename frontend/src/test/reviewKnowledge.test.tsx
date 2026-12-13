import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getCurrentUser } from '../api/auth';
import { searchKnowledge } from '../api/knowledge';
import { listOrders, updateOrderStatus } from '../api/orders';
import { AuthProvider } from '../auth/AuthContext';
import { KnowledgePage } from '../pages/KnowledgePage';
import { ReviewPage } from '../pages/ReviewPage';
import { createOrder, createOrderListResponse, testCurrentUser } from './fixtures';

vi.mock('../api/auth', () => ({
  getCurrentUser: vi.fn(),
  login: vi.fn(),
  loginDemo: vi.fn(),
  register: vi.fn(),
}));

vi.mock('../api/knowledge', () => ({
  searchKnowledge: vi.fn(),
}));

vi.mock('../api/orders', () => ({
  listOrders: vi.fn(),
  getOrder: vi.fn(),
  updateOrderStatus: vi.fn(),
}));

function renderWithSession(element: ReactNode) {
  localStorage.setItem('codguard.accessToken', 'test.token');
  return render(
    <MemoryRouter>
      <AuthProvider>{element}</AuthProvider>
    </MemoryRouter>
  );
}

describe('human review and store knowledge pages', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(getCurrentUser).mockReset().mockResolvedValue(testCurrentUser);
    vi.mocked(searchKnowledge).mockReset();
    vi.mocked(listOrders).mockReset();
    vi.mocked(updateOrderStatus).mockReset();
  });

  it('loads the backend human-review queue and applies a merchant decision', async () => {
    const user = userEvent.setup();
    const escalated = createOrder({
      verificationStatus: 'NEEDS_HUMAN_REVIEW',
      auditLog: [{
        action: 'ORDER_STATUS_UPDATED',
        actor: 'AI_AGENT',
        note: 'Knowledge evidence was not sufficient.',
        timestamp: '2026-01-05T11:00:00.000Z',
      }],
    });
    vi.mocked(listOrders)
      .mockResolvedValueOnce(createOrderListResponse([escalated], 1, 1))
      .mockResolvedValueOnce(createOrderListResponse());
    vi.mocked(updateOrderStatus).mockResolvedValue({
      ...escalated,
      verificationStatus: 'CONFIRMED',
    });

    renderWithSession(<ReviewPage />);
    expect(await screen.findByText('DEMO-ORDER-001')).toBeInTheDocument();
    expect(screen.getByText('Knowledge evidence was not sufficient.')).toBeInTheDocument();
    expect(screen.getByText(/Customer message history and AI confidence are not exposed/)).toBeInTheDocument();
    expect(listOrders).toHaveBeenCalledWith({
      status: 'NEEDS_HUMAN_REVIEW',
      page: 1,
      limit: 20,
    });

    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(updateOrderStatus).toHaveBeenCalledWith(escalated._id, 'CONFIRMED'));
    expect(await screen.findByText('No orders waiting for review')).toBeInTheDocument();
  });

  it('searches store-scoped knowledge by query and category and displays source excerpts', async () => {
    const user = userEvent.setup();
    vi.mocked(searchKnowledge).mockResolvedValue([{
      _id: 'chunk-01',
      sourceUrl: 'https://store.example/delivery',
      title: 'Delivery information',
      category: 'DELIVERY',
      content: 'Delivery normally takes three working days.',
      scrapedAt: '2026-01-05T10:00:00.000Z',
    }]);

    renderWithSession(<KnowledgePage />);
    expect(await screen.findByText('Demo Store')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Search query'), 'delivery time');
    await user.selectOptions(screen.getByLabelText('Knowledge category'), 'DELIVERY');
    await user.click(screen.getByRole('button', { name: 'Search' }));

    expect(await screen.findByText('Delivery normally takes three working days.')).toBeInTheDocument();
    expect(searchKnowledge).toHaveBeenCalledWith('delivery time', 'DELIVERY');
    expect(screen.getByRole('link', { name: 'Open source' })).toHaveAttribute('href', 'https://store.example/delivery');
    expect(screen.getByText('Completed')).toBeInTheDocument();
    expect(screen.getByText(/no API to list every chunk or trigger a crawl/i)).toBeInTheDocument();
  });

  it('displays knowledge search errors and empty results without creating fake content', async () => {
    const user = userEvent.setup();
    vi.mocked(searchKnowledge)
      .mockRejectedValueOnce(new Error('Knowledge search failed'))
      .mockResolvedValueOnce([]);

    renderWithSession(<KnowledgePage />);
    await screen.findByText('Demo Store');
    await user.type(screen.getByLabelText('Search query'), 'returns');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Knowledge search failed');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('No matching knowledge found')).toBeInTheDocument();
    expect(screen.queryByText('Sample policy content')).not.toBeInTheDocument();
  });
});
