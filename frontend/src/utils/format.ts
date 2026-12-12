import type { RiskLevel, VerificationStatus } from '../types/api';

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-PK', {
    style: 'currency',
    currency: 'PKR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatDate(value?: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function formatLabel(value: string): string {
  return value
    .toLowerCase()
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export const verificationStatuses: VerificationStatus[] = [
  'PENDING_VERIFICATION',
  'AWAITING_REPLY',
  'CLARIFICATION_NEEDED',
  'CONFIRMED',
  'CANCELLED',
  'RTO',
  'UNREACHABLE',
  'NEEDS_HUMAN_REVIEW',
];

export const riskLevels: RiskLevel[] = ['LOW', 'MEDIUM', 'HIGH'];
