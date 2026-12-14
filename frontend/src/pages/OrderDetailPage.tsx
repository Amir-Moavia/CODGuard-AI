import {
  ArrowLeft,
  Check,
  CircleAlert,
  Clock3,
  MapPin,
  MessageSquareText,
  Package,
  Phone,
  Send,
  ShieldAlert,
  UserRound,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  getOrder,
  getOrderConversation,
  simulateOrderConversation,
  updateOrderStatus,
  type ConversationMessage,
} from '../api/orders';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ErrorState, Skeleton } from '../components/ui/Feedback';
import { PageHeader } from '../components/ui/PageHeader';
import { RiskBadge, StatusBadge } from '../components/ui/StatusBadge';
import type { Order, VerificationStatus } from '../types/api';
import { errorMessage } from '../utils/errors';
import { formatCurrency, formatDate, formatLabel } from '../utils/format';
import { useAuth } from '../auth/AuthContext';
const canResolve = (status: VerificationStatus) => [
  'PENDING_VERIFICATION',
  'AWAITING_REPLY',
  'CLARIFICATION_NEEDED',
  'NEEDS_HUMAN_REVIEW',
].includes(status);

function SectionTitle({
  icon: Icon,
  title,
  subtitle,
}: {
  icon: typeof Package;
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="mb-4 flex items-center gap-3">
      <span className="flex size-9 items-center justify-center rounded-xl bg-slate-100 text-slate-600"><Icon size={17} /></span>
      <div>
        <h2 className="text-sm font-bold text-slate-900">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
      </div>
    </div>
  );
}

export function OrderDetailPage() {
  const { user } = useAuth();
  const isDemo = user?.isDemo === true;
  const { orderId = '' } = useParams();
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [conversation, setConversation] = useState<ConversationMessage[]>([]);
  const [customerMessage, setCustomerMessage] = useState('');
  const [sendingSimulation, setSendingSimulation] = useState(false);
  const [simulationNotice, setSimulationNotice] = useState('');
  const [simulationError, setSimulationError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [loadedOrder, loadedConversation] = await Promise.all([
        getOrder(orderId),
        getOrderConversation(orderId),
      ]);
      setOrder(loadedOrder);
      setConversation(loadedConversation);
    } catch (requestError) {
      setError(errorMessage(requestError, 'Order details could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => { void load(); }, [load, refresh]);

  async function changeStatus(status: 'CONFIRMED' | 'CANCELLED') {
    if (!order) return;
    setSaving(true);
    setActionError('');
    setNotice('');
    try {
      const updated = await updateOrderStatus(order._id, status);
      setOrder(updated);
      setNotice(`Order marked ${formatLabel(status).toLowerCase()}.`);
    } catch (requestError) {
      setActionError(errorMessage(requestError, 'Order status could not be updated.'));
    } finally {
      setSaving(false);
    }
  }

  async function simulateCustomerMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = customerMessage.trim();
    if (!order || !message || sendingSimulation) return;

    setSendingSimulation(true);
    setSimulationNotice('');
    setSimulationError('');
    try {
      const result = await simulateOrderConversation(order._id, message);
      setCustomerMessage('');
      setSimulationNotice(
        `${result.escalated
          ? 'The workflow escalated this message for human review. No reply was sent.'
          : `The ${formatLabel(result.intent).toLowerCase()} response was generated. No reply was sent.`} ${result.response}`
      );
      try {
        const [updatedOrder, updatedConversation] = await Promise.all([
          getOrder(order._id),
          getOrderConversation(order._id),
        ]);
        setOrder(updatedOrder);
        setConversation(updatedConversation);
      } catch (requestError) {
        setSimulationError(
          `The workflow completed, but the updated transcript could not be loaded: ${errorMessage(requestError, 'Refresh the page to view it.')}`
        );
      }
    } catch (requestError) {
      setSimulationError(errorMessage(requestError, 'The conversation simulation could not be completed.'));
    } finally {
      setSendingSimulation(false);
    }
  }

  if (loading) {
    return (
      <>
        <div className="mb-6 h-4 w-28 animate-pulse rounded bg-slate-100" />
        <Skeleton className="h-20 w-full" />
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <Skeleton className="h-72 w-full" />
          <Skeleton className="h-72 w-full" />
        </div>
      </>
    );
  }

  if (error || !order) {
    return (
      <>
        <Link to="/orders" className="mb-5 inline-flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-indigo-700">
          <ArrowLeft size={16} /> Back to orders
        </Link>
        <ErrorState message={error || 'Order was not found.'} onRetry={() => setRefresh((value) => value + 1)} />
      </>
    );
  }

  return (
    <>
      <Link to="/orders" className="mb-5 inline-flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-indigo-700">
        <ArrowLeft size={16} /> Back to orders
      </Link>
      {isDemo && (
        <div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-800">
          DEMO MODE — Sample merchant data. Orders and customers are fictional, and actions are isolated to the demo store.
        </div>
      )}
      <PageHeader
        title={order.externalOrderId}
        description={`Order created ${formatDate(order.createdAt)} · ID ${order._id}`}
        action={
          canResolve(order.verificationStatus) ? (
            <div className="flex gap-2">
              <Button variant="success" loading={saving} icon={<Check size={15} />} onClick={() => void changeStatus('CONFIRMED')}>
                Confirm order
              </Button>
              <Button variant="danger" loading={saving} icon={<X size={15} />} onClick={() => void changeStatus('CANCELLED')}>
                Cancel order
              </Button>
            </div>
          ) : null
        }
      />
      {notice && <p role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
      {actionError && <div className="mb-4"><ErrorState message={actionError} /></div>}

      <div className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm shadow-slate-900/[0.025]">
        <StatusBadge status={order.verificationStatus} />
        <RiskBadge level={order.riskAssessment.level} />
        <span className="text-xs text-slate-500">Risk score <strong className="ml-1 font-semibold tabular-nums text-slate-700">{order.riskAssessment.score}/100</strong></span>
        {order.riskAssessment.isDuplicate && (
          <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700">Possible duplicate</span>
        )}
      </div>

      {order.verificationStatus === 'NEEDS_HUMAN_REVIEW' && (
        <div className="mb-5 flex gap-3 rounded-2xl border border-indigo-200 bg-indigo-50 p-4 text-indigo-900">
          <CircleAlert className="mt-0.5 shrink-0 text-indigo-600" size={18} />
          <div>
            <p className="text-sm font-semibold">This order is escalated for human review.</p>
            <p className="mt-1 text-xs leading-5 text-indigo-800">
              Review the customer messages and any available citations below before deciding. A generated answer is not proof of delivery and is not sent automatically.
            </p>
          </div>
        </div>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[1.1fr_0.9fr]">
        <div className="space-y-5">
          <Card className="p-5 sm:p-6">
            <SectionTitle icon={UserRound} title="Customer & delivery" subtitle="Customer fields returned with this order" />
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Customer</p>
                <p className="mt-1 text-sm font-semibold text-slate-800">{order.customerName}</p>
              </div>
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Phone</p>
                <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-slate-700"><Phone size={13} className="text-slate-400" />{order.phoneRaw}</p>
              </div>
              <div className="sm:col-span-2">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Shipping address</p>
                <p className="mt-1 flex items-start gap-1.5 text-sm leading-6 text-slate-700"><MapPin size={14} className="mt-1 shrink-0 text-slate-400" />{order.shippingAddress.raw}</p>
                <p className={`mt-2 text-xs ${order.shippingAddress.isComplete ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {order.shippingAddress.isComplete
                    ? 'Address completeness check passed'
                    : `Address may need clarification${order.shippingAddress.missingFields.length ? ` · Missing: ${order.shippingAddress.missingFields.join(', ')}` : ''}`}
                </p>
              </div>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="p-5 pb-3 sm:px-6"><SectionTitle icon={Package} title="Order items" subtitle={`${order.items.length} line item${order.items.length === 1 ? '' : 's'}`} /></div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[400px] text-left text-sm">
                <thead className="border-y border-slate-100 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <tr><th className="px-6 py-3">Item</th><th className="px-4 py-3 text-right">Qty</th><th className="px-6 py-3 text-right">Price</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {order.items.map((item, index) => (
                    <tr key={`${item.sku ?? item.name}-${index}`}>
                      <td className="px-6 py-3.5">
                        <p className="font-medium text-slate-800">{item.name}</p>
                        {item.sku && <p className="mt-0.5 text-xs text-slate-400">SKU {item.sku}</p>}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-slate-600">{item.quantity}</td>
                      <td className="px-6 py-3.5 text-right tabular-nums text-slate-700">{formatCurrency(item.pricePKR)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-slate-100 px-6 py-4">
              <span className="text-sm font-semibold text-slate-600">Order total</span>
              <span className="text-lg font-bold tabular-nums text-slate-950">{formatCurrency(order.totalAmountPKR)}</span>
            </div>
          </Card>

          <Card className="p-5 sm:p-6">
            <SectionTitle icon={ShieldAlert} title="Risk assessment" subtitle="Deterministic rules; a decision-support signal, not a fraud verdict" />
            <div className="mb-4 rounded-xl border border-indigo-100 bg-indigo-50 px-3.5 py-3">
              <p className="text-[10px] font-bold uppercase tracking-wide text-indigo-600">Recommended merchant action</p>
              <p className="mt-1 text-xs leading-5 text-indigo-950">
                {order.riskAssessment.recommendedAction || 'No recommendation was recorded for this assessment.'}
              </p>
            </div>
            {order.riskAssessment.reasons.length ? (
              <ul className="space-y-3">
                {order.riskAssessment.reasons.map((reason, index) => (
                  <li key={`${reason.code}-${index}`} className="flex items-start justify-between gap-4 rounded-xl bg-slate-50 px-3.5 py-3">
                    <div>
                      <p className="text-xs font-semibold text-slate-800">{formatLabel(reason.code)}</p>
                      <p className="mt-1 text-xs leading-5 text-slate-500">{reason.message}</p>
                    </div>
                    <span className="shrink-0 rounded-full bg-white px-2 py-1 text-[10px] font-semibold text-slate-600">+{reason.points}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-xl bg-emerald-50 px-4 py-3 text-xs text-emerald-800">No risk reasons were recorded for this order.</p>
            )}
            {order.riskAssessment.duplicateOfOrderId && (
              <Link to={`/orders/${order.riskAssessment.duplicateOfOrderId}`} className="mt-4 inline-flex text-xs font-semibold text-indigo-700 hover:text-indigo-900">
                View matched order <span className="ml-1">→</span>
              </Link>
            )}
          </Card>
        </div>

        <div className="space-y-5">
          <Card className="p-5 sm:p-6">
            <SectionTitle icon={MessageSquareText} title="Conversation & AI review" subtitle="Persisted inbound and outbound messages" />
            <p className="mb-3 text-[11px] leading-5 text-slate-500">
              Preloaded demo examples are labeled. Other generated replies have not been transmitted to the customer; citations link to supporting store knowledge when present.
            </p>
            <form onSubmit={simulateCustomerMessage} className="mb-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <label htmlFor="customer-message-simulation" className="text-xs font-semibold text-slate-800">
                Simulate a customer message
              </label>
              <p className="mt-1 text-[11px] leading-5 text-slate-500">
                Submitting runs the existing conversation workflow and may use your configured AI provider. It does not send WhatsApp or other outbound messages.
              </p>
              <textarea
                id="customer-message-simulation"
                value={customerMessage}
                onChange={(event) => setCustomerMessage(event.target.value)}
                maxLength={2000}
                rows={3}
                className="mt-3 w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
                placeholder="Ask a store question or reply about this order"
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] text-slate-400">{customerMessage.length}/2000</span>
                <Button
                  type="submit"
                  loading={sendingSimulation}
                  disabled={!customerMessage.trim()}
                  icon={<Send size={14} />}
                >
                  Run conversation
                </Button>
              </div>
            </form>
            {simulationNotice && (
              <p role="status" className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                {simulationNotice}
              </p>
            )}
            {simulationError && (
              <p role="alert" className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {simulationError}
              </p>
            )}
            {conversation.length ? (
              <div className="space-y-3">
                {[...conversation].reverse().slice(0, 8).map((message) => (
                  <div
                    key={message._id}
                    className={`rounded-xl px-3.5 py-3 ${message.direction === 'OUTBOUND' ? 'ml-6 bg-indigo-50 text-indigo-950' : 'mr-6 bg-slate-50 text-slate-800'}`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                        {message.isDemoExample
                          ? 'Preconfigured demo example'
                          : message.direction === 'INBOUND'
                            ? 'Customer'
                            : 'CODGuard AI · generated, not sent'}
                      </p>
                      <p className="text-[10px] text-slate-400">{formatDate(message.createdAt)}</p>
                    </div>
                    <p className="mt-1.5 text-xs leading-5">{message.body}</p>
                    <div className="mt-2 flex flex-wrap gap-2 text-[10px] text-slate-500">
                      <span>{formatLabel(message.detectedIntent)}</span>
                      <span>{message.channel}</span>
                      <span>{message.deliveryStatus}</span>
                    </div>
                    {message.citations.length > 0 && (
                      <div className="mt-2 space-y-1">
                        {message.citations.map((citation) => (
                          <a key={citation.url} href={citation.url} target="_blank" rel="noreferrer" className="block truncate text-[10px] font-semibold text-indigo-700 hover:text-indigo-900">
                            {citation.title || citation.url}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-5">
                <p className="text-sm font-semibold text-slate-700">No conversation messages yet</p>
                <p className="mt-1.5 text-xs leading-5 text-slate-500">
                  Persisted inbound and outbound messages will appear here for this order.
                </p>
              </div>
            )}
          </Card>

          <Card className="p-5 sm:p-6">
            <SectionTitle icon={Clock3} title="Audit history" subtitle="Order events returned by the backend" />
            {order.auditLog.length ? (
              <ol className="space-y-0">
                {[...order.auditLog].reverse().map((entry, index) => (
                  <li key={`${entry.action}-${entry.timestamp}-${index}`} className="relative flex gap-3 pb-5 last:pb-0">
                    {index < order.auditLog.length - 1 && <span aria-hidden="true" className="absolute left-[5px] top-3 h-full w-px bg-slate-200" />}
                    <span className="relative mt-1 size-2.5 shrink-0 rounded-full border-2 border-indigo-500 bg-white" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-800">{formatLabel(entry.action)}</p>
                      <p className="mt-1 text-xs leading-5 text-slate-500">{entry.note || `Recorded by ${entry.actor}`}</p>
                      <p className="mt-1 text-[10px] text-slate-400">{formatDate(entry.timestamp)} · {entry.actor}</p>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-xs text-slate-500">No audit entries were returned.</p>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
