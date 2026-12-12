import type { RiskLevel, VerificationStatus } from '../../types/api';
import { formatLabel } from '../../utils/format';

const statusStyles: Record<VerificationStatus, string> = {
  PENDING_VERIFICATION: 'border-sky-200 bg-sky-50 text-sky-700',
  AWAITING_REPLY: 'border-amber-200 bg-amber-50 text-amber-700',
  CLARIFICATION_NEEDED: 'border-orange-200 bg-orange-50 text-orange-700',
  CONFIRMED: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  CANCELLED: 'border-rose-200 bg-rose-50 text-rose-700',
  RTO: 'border-rose-200 bg-rose-50 text-rose-700',
  UNREACHABLE: 'border-slate-200 bg-slate-100 text-slate-600',
  NEEDS_HUMAN_REVIEW: 'border-indigo-200 bg-indigo-50 text-indigo-700',
};

const riskStyles: Record<RiskLevel, string> = {
  LOW: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  MEDIUM: 'border-amber-200 bg-amber-50 text-amber-700',
  HIGH: 'border-rose-200 bg-rose-50 text-rose-700',
};

export function StatusBadge({ status }: { status: VerificationStatus }) {
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-semibold ${statusStyles[status]}`}>
      {formatLabel(status)}
    </span>
  );
}

export function RiskBadge({ level }: { level: RiskLevel }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-semibold ${riskStyles[level]}`}>
      <span className="size-1.5 rounded-full bg-current" />
      {formatLabel(level)} risk
    </span>
  );
}
