import { AlertOctagon, Check, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { listOrders, updateOrderStatus } from '../api/orders';
import { OrderTableSkeleton } from '../components/OrderTable';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState, ErrorState } from '../components/ui/Feedback';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusBadge } from '../components/ui/StatusBadge';
import type { Order, Pagination } from '../types/api';
import { errorMessage } from '../utils/errors';
import { formatDate } from '../utils/format';

export function ReviewPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await listOrders({ status: 'NEEDS_HUMAN_REVIEW', page, limit: 20 });
      setOrders(result.orders);
      setPagination(result.pagination);
    } catch (requestError) {
      setError(errorMessage(requestError, 'Human review queue could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => { void load(); }, [load, refresh]);

  async function resolve(order: Order, status: 'CONFIRMED' | 'CANCELLED' | 'AWAITING_REPLY') {
    setUpdating(order._id);
    setNotice('');
    setError('');
    try {
      await updateOrderStatus(order._id, status);
      setNotice(`${order.externalOrderId} marked ${status.toLowerCase()}.`);
      setRefresh((value) => value + 1);
    } catch (requestError) {
      setError(errorMessage(requestError, 'Order status could not be updated.'));
    } finally {
      setUpdating('');
    }
  }

  return (
    <>
      <PageHeader
        title="Human review"
        description="Orders whose current backend status requires merchant attention."
        action={
          <div className="inline-flex items-center gap-2 rounded-lg border border-indigo-100 bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-700">
            <AlertOctagon size={15} />
            Needs human review
          </div>
        }
      />
      {notice && <p role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
      {error && <div className="mb-4"><ErrorState message={error} onRetry={() => setRefresh((value) => value + 1)} /></div>}

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-1 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Review queue</h2>
            <p className="mt-1 text-xs text-slate-500">Only the backend’s NEEDS_HUMAN_REVIEW filter is used.</p>
          </div>
          {pagination && <span className="text-xs text-slate-500">{pagination.total} order{pagination.total === 1 ? '' : 's'}</span>}
        </div>
        {loading ? (
          <OrderTableSkeleton />
        ) : orders.length ? (
          <div className="divide-y divide-slate-100">
            {orders.map((order) => (
              <article key={order._id} className="flex flex-col gap-4 px-5 py-5 lg:flex-row lg:items-center lg:justify-between lg:px-6">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link to={`/orders/${order._id}`} className="font-semibold text-slate-900 hover:text-indigo-700">{order.externalOrderId}</Link>
                    <StatusBadge status={order.verificationStatus} />
                  </div>
                  <p className="mt-2 text-sm font-medium text-slate-700">{order.customerName} <span className="font-normal text-slate-400">· {order.phoneRaw}</span></p>
                  <p className="mt-1 text-xs text-slate-500">Created {formatDate(order.createdAt)}</p>
                  <p className="mt-2 max-w-2xl text-xs leading-5 text-slate-500">
                    {order.auditLog.at(-1)?.note || 'No escalation note is available in the order record.'}
                  </p>
                  <p className="mt-2 text-[11px] text-indigo-700">
                    Open the order to review its persisted conversation and any supporting citations.
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Link to={`/orders/${order._id}`} className="inline-flex min-h-10 items-center rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                    Review order
                  </Link>
                  <Button
                    variant="secondary"
                    loading={updating === order._id}
                    onClick={() => void resolve(order, 'AWAITING_REPLY')}
                  >
                    Return to AI
                  </Button>
                  <Button
                    variant="success"
                    loading={updating === order._id}
                    icon={<Check size={15} />}
                    onClick={() => void resolve(order, 'CONFIRMED')}
                  >
                    Confirm
                  </Button>
                  <Button
                    variant="danger"
                    loading={updating === order._id}
                    icon={<X size={15} />}
                    onClick={() => void resolve(order, 'CANCELLED')}
                  >
                    Cancel
                  </Button>
                </div>
              </article>
            ))}
          </div>
        ) : error ? null : (
          <EmptyState
            title="No orders waiting for review"
            description="When the backend escalates an order to NEEDS_HUMAN_REVIEW, it will appear here."
          />
        )}
        {pagination && pagination.totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-100 px-5 py-4">
            <span className="text-xs text-slate-500">Page {pagination.page} of {pagination.totalPages}</span>
            <div className="flex gap-2">
              <Button variant="secondary" disabled={!pagination.hasPreviousPage || loading} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous</Button>
              <Button variant="secondary" disabled={!pagination.hasNextPage || loading} onClick={() => setPage((value) => value + 1)}>Next</Button>
            </div>
          </div>
        )}
      </Card>
    </>
  );
}
