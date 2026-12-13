import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  CheckCircle2,
  CircleDollarSign,
  ClipboardList,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Link } from 'react-router-dom';
import { listOrders } from '../api/orders';
import { Card } from '../components/ui/Card';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/Feedback';
import { PageHeader } from '../components/ui/PageHeader';
import { OrderTable } from '../components/OrderTable';
import { formatLabel, verificationStatuses } from '../utils/format';
import { errorMessage } from '../utils/errors';
import type { Order, RiskLevel, VerificationStatus } from '../types/api';

const statusColors: Record<VerificationStatus, string> = {
  PENDING_VERIFICATION: '#0ea5e9',
  AWAITING_REPLY: '#f59e0b',
  CLARIFICATION_NEEDED: '#f97316',
  CONFIRMED: '#10b981',
  CANCELLED: '#f43f5e',
  RTO: '#be123c',
  UNREACHABLE: '#64748b',
  NEEDS_HUMAN_REVIEW: '#6366f1',
};

const riskColors: Record<RiskLevel, string> = {
  LOW: '#10b981',
  MEDIUM: '#f59e0b',
  HIGH: '#f43f5e',
};

interface DashboardData {
  total: number;
  statusCounts: Record<VerificationStatus, number>;
  riskCounts: Record<RiskLevel, number>;
  recentOrders: Order[];
}

async function countOrders(filter: { status?: VerificationStatus; riskLevel?: RiskLevel }) {
  const result = await listOrders({ ...filter, page: 1, limit: 1 });
  return result.pagination.total;
}

async function loadDashboardData(): Promise<DashboardData> {
  const statusCountsPromise = Promise.all(
    verificationStatuses.map(async (status) => [status, await countOrders({ status })] as const)
  );
  const riskLevels: RiskLevel[] = ['LOW', 'MEDIUM', 'HIGH'];
  const riskCountsPromise = Promise.all(
    riskLevels.map(async (riskLevel) => [riskLevel, await countOrders({ riskLevel })] as const)
  );
  const [total, statusEntries, riskEntries, recentResult] = await Promise.all([
    countOrders({}),
    statusCountsPromise,
    riskCountsPromise,
    listOrders({ page: 1, limit: 6 }),
  ]);
  return {
    total,
    statusCounts: Object.fromEntries(statusEntries) as Record<VerificationStatus, number>,
    riskCounts: Object.fromEntries(riskEntries) as Record<RiskLevel, number>,
    recentOrders: recentResult.orders,
  };
}

function MetricCard({
  label,
  value,
  hint,
  icon: Icon,
  tone,
}: {
  label: string;
  value: number;
  hint: string;
  icon: typeof ClipboardList;
  tone: 'indigo' | 'sky' | 'emerald' | 'rose' | 'amber';
}) {
  const tones = {
    indigo: 'bg-indigo-50 text-indigo-600',
    sky: 'bg-sky-50 text-sky-600',
    emerald: 'bg-emerald-50 text-emerald-600',
    rose: 'bg-rose-50 text-rose-600',
    amber: 'bg-amber-50 text-amber-600',
  };
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-slate-500">{label}</p>
          <p className="mt-3 text-[29px] font-bold leading-none tracking-tight tabular-nums text-slate-950">{value.toLocaleString()}</p>
          <p className="mt-2 text-[11px] text-slate-400">{hint}</p>
        </div>
        <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${tones[tone]}`}>
          <Icon aria-hidden="true" size={19} />
        </span>
      </div>
    </Card>
  );
}

export function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    loadDashboardData()
      .then((result) => {
        if (active) setData(result);
      })
      .catch((requestError: unknown) => {
        if (active) setError(errorMessage(requestError, 'Dashboard data could not be loaded.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [refresh]);

  const statusData = data
    ? verificationStatuses
        .map((status) => ({ name: formatLabel(status), status, value: data.statusCounts[status] }))
        .filter((entry) => entry.value > 0)
    : [];
  const riskData = data
    ? (['LOW', 'MEDIUM', 'HIGH'] as RiskLevel[]).map((level) => ({
        name: formatLabel(level),
        value: data.riskCounts[level],
      }))
    : [];
  const pending = data?.statusCounts.PENDING_VERIFICATION ?? 0;
  const confirmed = data?.statusCounts.CONFIRMED ?? 0;
  const cancelled = data?.statusCounts.CANCELLED ?? 0;
  const highRisk = data?.riskCounts.HIGH ?? 0;
  const rto = data?.statusCounts.RTO ?? 0;
  const humanReview = data?.statusCounts.NEEDS_HUMAN_REVIEW ?? 0;

  return (
    <>
      <PageHeader
        title="Operations overview"
        description="A live snapshot of order verification, risk, and outcomes for your store."
        action={
          <Link to="/orders" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2">
            View orders <ArrowRight aria-hidden="true" size={16} />
          </Link>
        }
      />

      {error && <ErrorState message={error} onRetry={() => setRefresh((value) => value + 1)} />}

      <section aria-label="Order metrics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
        {loading
          ? Array.from({ length: 6 }, (_, index) => (
              <Card key={index} className="p-5">
                <Skeleton className="h-3 w-28" />
                <Skeleton className="mt-4 h-8 w-20" />
                <Skeleton className="mt-3 h-3 w-24" />
              </Card>
            ))
          : (
            <>
              <MetricCard label="Total orders" value={data?.total ?? 0} hint="Across all verification states" icon={ClipboardList} tone="indigo" />
              <MetricCard label="Pending verification" value={pending} hint="Waiting for a decision" icon={ArrowDownRight} tone="sky" />
              <MetricCard label="Confirmed" value={confirmed} hint="Merchant-confirmed orders" icon={CheckCircle2} tone="emerald" />
              <MetricCard label="Cancelled" value={cancelled} hint="Orders marked cancelled" icon={CircleDollarSign} tone="rose" />
              <MetricCard label="High risk" value={highRisk} hint="Risk level flagged HIGH" icon={ShieldAlert} tone="amber" />
              <MetricCard label="Human review" value={humanReview} hint="Cases awaiting merchant attention" icon={AlertTriangle} tone="indigo" />
            </>
          )}
      </section>

      <section className="mt-5 grid gap-5 xl:grid-cols-[1.4fr_1fr]">
        <Card className="min-h-[330px] p-5 sm:p-6">
          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Verification status</h2>
              <p className="mt-1 text-xs text-slate-500">Order counts by current backend status</p>
            </div>
            <span className="rounded-lg bg-slate-50 p-2 text-slate-500"><ClipboardList size={17} /></span>
          </div>
          {loading ? (
            <Skeleton className="mt-7 h-[235px] w-full" />
          ) : !data?.total ? (
            <EmptyState title="No order activity yet" description="Status visualizations will appear when your store has orders." />
          ) : (
            <div className="mt-4 grid min-h-[245px] grid-cols-1 items-center gap-4 sm:grid-cols-[220px_1fr]">
              <div className="h-[225px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={statusData} dataKey="value" nameKey="name" innerRadius={62} outerRadius={88} paddingAngle={3} stroke="none">
                      {statusData.map((entry) => (
                        <Cell key={entry.status} fill={statusColors[entry.status]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2">
                {statusData.map((entry) => (
                  <div key={entry.status} className="flex min-w-0 items-center justify-between gap-2 rounded-lg px-2 py-1.5">
                    <span className="flex min-w-0 items-center gap-2 text-xs text-slate-600">
                      <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: statusColors[entry.status] }} />
                      <span className="truncate">{entry.name}</span>
                    </span>
                    <span className="text-xs font-semibold tabular-nums text-slate-800">{entry.value}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>

        <Card className="min-h-[330px] p-5 sm:p-6">
          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Risk distribution</h2>
              <p className="mt-1 text-xs text-slate-500">Stored risk assessment levels</p>
            </div>
            <span className="rounded-lg bg-rose-50 p-2 text-rose-500"><AlertTriangle size={17} /></span>
          </div>
          {loading ? (
            <Skeleton className="mt-7 h-[235px] w-full" />
          ) : !data?.total ? (
            <EmptyState title="Risk data not available yet" description="Risk distribution will be based on assessments saved with your orders." />
          ) : (
            <div className="mt-6 h-[235px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={riskData} margin={{ top: 8, right: 12, left: -20, bottom: 0 }}>
                  <CartesianGrid stroke="#eef2f7" vertical={false} />
                  <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 11 }} />
                  <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: '#94a3b8', fontSize: 10 }} />
                  <Tooltip cursor={{ fill: '#f8fafc' }} />
                  <Bar dataKey="value" name="Orders" radius={[7, 7, 0, 0]} maxBarSize={48}>
                    {riskData.map((entry) => (
                      <Cell key={entry.name} fill={riskColors[entry.name.toUpperCase() as RiskLevel]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </section>

      <section className="mt-5 grid gap-5 xl:grid-cols-[1.6fr_0.8fr]">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-5 py-5 sm:px-6">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Recent orders</h2>
              <p className="mt-1 text-xs text-slate-500">Latest orders from your store</p>
            </div>
            <Link to="/orders" className="text-xs font-semibold text-indigo-700 hover:text-indigo-900">All orders <span aria-hidden="true">→</span></Link>
          </div>
          {loading ? (
            <div className="space-y-2 px-5 pb-5"><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /></div>
          ) : data?.recentOrders.length ? (
            <OrderTable orders={data.recentOrders} />
          ) : (
            <EmptyState title="Your order list is clear" description="Orders created through the backend will appear here. This dashboard does not use sample data." />
          )}
        </Card>

        <Card className="flex flex-col justify-between overflow-hidden bg-gradient-to-br from-navy-950 to-slate-900 p-6 text-white">
          <div>
            <span className="inline-flex size-10 items-center justify-center rounded-xl bg-white/10 text-indigo-200">
              <RotateCcw aria-hidden="true" size={19} />
            </span>
            <h2 className="mt-5 text-lg font-semibold">Return to origin</h2>
            <p className="mt-2 max-w-xs text-xs leading-5 text-slate-300">
              Orders explicitly marked RTO by your workflow.
            </p>
          </div>
          <div className="mt-8 flex items-end justify-between">
            <div>
              <p className="text-4xl font-bold tabular-nums">{loading ? '—' : rto.toLocaleString()}</p>
              <p className="mt-1 text-[11px] text-slate-400">Recorded RTO orders</p>
            </div>
            <Link to="/orders?status=RTO" aria-label="View return-to-origin orders" className="flex size-9 items-center justify-center rounded-xl border border-white/15 text-slate-300 hover:bg-white/10">
              <ArrowRight size={17} />
            </Link>
          </div>
        </Card>
      </section>
    </>
  );
}
