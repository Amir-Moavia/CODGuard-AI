import { Search, SlidersHorizontal, X } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { listOrders } from '../api/orders';
import { OrderTable, OrderTableSkeleton } from '../components/OrderTable';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState, ErrorState } from '../components/ui/Feedback';
import { PageHeader } from '../components/ui/PageHeader';
import type { Order, OrderFilters, Pagination, RiskLevel, VerificationStatus } from '../types/api';
import { errorMessage } from '../utils/errors';
import { formatLabel, riskLevels, verificationStatuses } from '../utils/format';

const selectClass = 'h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100';

export function OrdersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialStatus = verificationStatuses.includes(searchParams.get('status') as VerificationStatus)
    ? searchParams.get('status') as VerificationStatus
    : '';
  const [searchText, setSearchText] = useState(searchParams.get('search') ?? '');
  const [filters, setFilters] = useState<OrderFilters>({
    status: initialStatus || undefined,
    riskLevel: undefined,
    search: searchParams.get('search') ?? undefined,
    page: 1,
    limit: 20,
  });
  const [orders, setOrders] = useState<Order[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await listOrders(filters);
      setOrders(result.orders);
      setPagination(result.pagination);
    } catch (requestError) {
      setError(errorMessage(requestError, 'Orders could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => { void load(); }, [load, refresh]);

  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const search = searchText.trim();
    setFilters((current) => ({ ...current, search: search || undefined, page: 1 }));
    const next = new URLSearchParams(searchParams);
    if (search) next.set('search', search);
    else next.delete('search');
    setSearchParams(next, { replace: true });
  }

  function updateFilter<K extends 'status' | 'riskLevel'>(key: K, value: OrderFilters[K] | '') {
    setFilters((current) => ({ ...current, [key]: value || undefined, page: 1 }));
    if (key === 'status') {
      const next = new URLSearchParams(searchParams);
      if (value) next.set('status', value);
      else next.delete('status');
      setSearchParams(next, { replace: true });
    }
  }

  function clearFilters() {
    setSearchText('');
    setFilters({ page: 1, limit: 20 });
    setSearchParams({}, { replace: true });
  }

  const hasFilters = Boolean(filters.search || filters.status || filters.riskLevel);
  const start = pagination?.total ? ((pagination.page - 1) * pagination.limit) + 1 : 0;
  const end = pagination ? Math.min(pagination.page * pagination.limit, pagination.total) : 0;

  return (
    <>
      <PageHeader
        title="Orders"
        description="Search and review orders using the filters supported by your store API."
        action={
          <div className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-500">
            <SlidersHorizontal size={15} />
            Server-side filters
          </div>
        }
      />

      <Card className="overflow-hidden">
        <form onSubmit={applySearch} className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:p-5">
          <div className="relative min-w-0 flex-1">
            <Search aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
            <label htmlFor="order-search" className="sr-only">Search orders</label>
            <input
              id="order-search"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
              placeholder="Search order, customer, phone or address"
              maxLength={100}
            />
          </div>
          <label className="sr-only" htmlFor="status-filter">Filter by verification status</label>
          <select
            id="status-filter"
            className={selectClass}
            value={filters.status ?? ''}
            onChange={(event) => updateFilter('status', event.target.value as VerificationStatus | '')}
          >
            <option value="">All statuses</option>
            {verificationStatuses.map((status) => <option key={status} value={status}>{formatLabel(status)}</option>)}
          </select>
          <label className="sr-only" htmlFor="risk-filter">Filter by risk level</label>
          <select
            id="risk-filter"
            className={selectClass}
            value={filters.riskLevel ?? ''}
            onChange={(event) => updateFilter('riskLevel', event.target.value as RiskLevel | '')}
          >
            <option value="">All risk levels</option>
            {riskLevels.map((level) => <option key={level} value={level}>{formatLabel(level)} risk</option>)}
          </select>
          <Button type="submit" icon={<Search size={15} />}>Search</Button>
          {hasFilters && (
            <Button type="button" variant="ghost" className="px-2.5" icon={<X size={15} />} onClick={clearFilters}>
              <span className="sr-only sm:not-sr-only">Clear</span>
            </Button>
          )}
        </form>

        <div className="flex items-center justify-between px-5 py-3.5">
          <p className="text-xs text-slate-500">
            {loading ? 'Loading orders…' : pagination ? `Showing ${start}–${end} of ${pagination.total} orders` : 'Orders'}
          </p>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Newest first</p>
        </div>

        {error ? (
          <div className="p-5"><ErrorState message={error} onRetry={() => setRefresh((value) => value + 1)} /></div>
        ) : loading ? (
          <OrderTableSkeleton />
        ) : orders.length ? (
          <OrderTable orders={orders} />
        ) : (
          <EmptyState
            title={hasFilters ? 'No matching orders' : 'No orders yet'}
            description={hasFilters ? 'Try adjusting the search or filters to see more results.' : 'Orders created for this store will appear here. No sample orders are shown.'}
            action={hasFilters ? <Button className="mt-4" variant="secondary" onClick={clearFilters}>Clear filters</Button> : undefined}
          />
        )}

        {pagination && pagination.totalPages > 1 && (
          <div className="flex flex-col gap-3 border-t border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-slate-500">Page {pagination.page} of {pagination.totalPages}</p>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                disabled={!pagination.hasPreviousPage || loading}
                onClick={() => setFilters((current) => ({ ...current, page: Math.max(1, (current.page ?? 1) - 1) }))}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                disabled={!pagination.hasNextPage || loading}
                onClick={() => setFilters((current) => ({ ...current, page: (current.page ?? 1) + 1 }))}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>
    </>
  );
}
