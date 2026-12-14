import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import App from '../App';
import { AuthProvider } from '../auth/AuthContext';
import { getCurrentUser, login, loginDemo, register } from '../api/auth';
import { getDashboardSummary, listOrders } from '../api/orders';
import { ApiError } from '../api/client';
import { createOrderListResponse, testCurrentUser } from './fixtures';

vi.mock('../api/auth', () => ({
  getCurrentUser: vi.fn(),
  login: vi.fn(),
  loginDemo: vi.fn(),
  register: vi.fn(),
}));

vi.mock('../api/orders', () => ({
  listOrders: vi.fn(),
  getDashboardSummary: vi.fn(),
  getOrderConversation: vi.fn(),
  getOrder: vi.fn(),
  updateOrderStatus: vi.fn(),
}));

function renderApp(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider><App /></AuthProvider>
    </MemoryRouter>
  );
}

describe('authentication and protected routes', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(getCurrentUser).mockReset();
    vi.mocked(login).mockReset();
    vi.mocked(loginDemo).mockReset();
    vi.mocked(register).mockReset();
    vi.mocked(listOrders).mockReset().mockResolvedValue(createOrderListResponse());
    vi.mocked(getDashboardSummary).mockReset().mockResolvedValue({
      total: 0,
      statusCounts: {
        PENDING_VERIFICATION: 0,
        AWAITING_REPLY: 0,
        CLARIFICATION_NEEDED: 0,
        CONFIRMED: 0,
        CANCELLED: 0,
        RTO: 0,
        UNREACHABLE: 0,
        NEEDS_HUMAN_REVIEW: 0,
      },
      riskCounts: { LOW: 0, MEDIUM: 0, HIGH: 0 },
      recentOrders: [],
    });
  });

  it('redirects an unauthenticated protected route to sign in', async () => {
    renderApp('/orders');

    expect(await screen.findByRole('heading', { name: 'Sign in to your account' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email address')).toBeInTheDocument();
  });

  it('logs in, stores the JWT, and opens the protected dashboard', async () => {
    const user = userEvent.setup();
    vi.mocked(login).mockResolvedValue({
      token: 'test.jwt.token',
      user: testCurrentUser.user,
      store: testCurrentUser.store,
    });

    renderApp('/orders');
    await user.type(screen.getByLabelText('Email address'), ' MERCHANT@example.test ');
    await user.type(screen.getByLabelText('Password'), 'secret123');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(localStorage.getItem('codguard.accessToken')).toBe('test.jwt.token'));
    expect(login).toHaveBeenCalledWith({ email: 'merchant@example.test', password: 'secret123' });
  });

  it('offers and completes the live demo login flow', async () => {
    const user = userEvent.setup();
    vi.mocked(loginDemo).mockResolvedValue({
      token: 'demo.jwt.token',
      user: { ...testCurrentUser.user, isDemo: true },
      store: { ...testCurrentUser.store, isDemo: true },
    });

    renderApp('/login');
    await user.click(await screen.findByRole('button', { name: 'Explore Live Demo' }));

    await waitFor(() => expect(localStorage.getItem('codguard.accessToken')).toBe('demo.jwt.token'));
    expect(loginDemo).toHaveBeenCalledOnce();
  });

  it('restores a valid stored session and grants access to protected routes', async () => {
    localStorage.setItem('codguard.accessToken', 'valid.jwt');
    vi.mocked(getCurrentUser).mockResolvedValue(testCurrentUser);

    renderApp('/orders');

    expect(await screen.findByRole('heading', { name: 'Orders', level: 1 })).toBeInTheDocument();
    expect(getCurrentUser).toHaveBeenCalledOnce();
    expect(screen.queryByRole('heading', { name: 'Sign in to your account' })).not.toBeInTheDocument();
  });

  it('validates login fields and displays backend authentication errors', async () => {
    const user = userEvent.setup();
    renderApp('/login');
    await user.type(screen.getByLabelText('Email address'), 'not-an-email');
    await user.type(screen.getByLabelText('Password'), 'short');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('valid email address');
    expect(login).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText('Email address'));
    await user.type(screen.getByLabelText('Email address'), 'merchant@example.test');
    await user.clear(screen.getByLabelText('Password'));
    await user.type(screen.getByLabelText('Password'), 'secret123');
    vi.mocked(login).mockRejectedValue(new Error('Invalid email or password'));
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
  });

  it('registers a merchant with optional store fields and establishes the returned session', async () => {
    const user = userEvent.setup();
    vi.mocked(register).mockResolvedValue({
      token: 'registered.jwt',
      user: testCurrentUser.user,
      store: testCurrentUser.store,
    });

    renderApp('/register');
    expect(await screen.findByRole('heading', { name: 'Create your merchant account' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Your name'), 'Demo Merchant');
    await user.type(screen.getByLabelText('Store name optional'), 'Demo Store');
    await user.type(screen.getByLabelText('Website optional'), 'https://store.example');
    await user.type(screen.getByLabelText('Email address'), 'merchant@example.test');
    await user.type(screen.getByLabelText('Password'), 'secret123');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(register).toHaveBeenCalledWith({
      name: 'Demo Merchant',
      storeName: 'Demo Store',
      websiteUrl: 'https://store.example',
      email: 'merchant@example.test',
      password: 'secret123',
    });
    expect(localStorage.getItem('codguard.accessToken')).toBe('registered.jwt');
  });

  it('clears an expired session and returns the user to login', async () => {
    localStorage.setItem('codguard.accessToken', 'expired.token');
    vi.mocked(getCurrentUser).mockRejectedValue(
      new ApiError('Invalid or expired authentication token', 'UNAUTHORIZED', 401)
    );

    renderApp('/');

    expect(await screen.findByRole('heading', { name: 'Sign in to your account' })).toBeInTheDocument();
    await waitFor(() => expect(localStorage.getItem('codguard.accessToken')).toBeNull());
  });

  it('preserves the token and retries session restoration after a temporary API failure', async () => {
    const user = userEvent.setup();
    localStorage.setItem('codguard.accessToken', 'temporarily-valid.token');
    vi.mocked(getCurrentUser)
      .mockRejectedValueOnce(new Error('Unable to reach the CODGuard API.'))
      .mockResolvedValueOnce(testCurrentUser);

    renderApp('/orders');

    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to verify your session');
    expect(localStorage.getItem('codguard.accessToken')).toBe('temporarily-valid.token');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Orders', level: 1 })).toBeInTheDocument();
    expect(getCurrentUser).toHaveBeenCalledTimes(2);
  });

  it('clears the session and redirects to sign in on logout', async () => {
    const user = userEvent.setup();
    localStorage.setItem('codguard.accessToken', 'valid.jwt');
    vi.mocked(getCurrentUser).mockResolvedValue(testCurrentUser);

    renderApp('/orders');

    expect(await screen.findByRole('heading', { name: 'Orders', level: 1 })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('heading', { name: 'Sign in to your account' })).toBeInTheDocument();
    expect(localStorage.getItem('codguard.accessToken')).toBeNull();
  });

  it('keeps form submission keyboard-accessible', async () => {
    const user = userEvent.setup();
    vi.mocked(login).mockResolvedValue({
      token: 'keyboard.jwt',
      user: testCurrentUser.user,
      store: testCurrentUser.store,
    });
    renderApp('/orders');
    await user.type(screen.getByLabelText('Email address'), 'merchant@example.test');
    await user.type(screen.getByLabelText('Password'), 'secret123');
    screen.getByLabelText('Password').focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(localStorage.getItem('codguard.accessToken')).toBe('keyboard.jwt'));
  });
});
