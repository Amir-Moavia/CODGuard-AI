import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Order } from '../types/api';
import { formatCurrency, formatDate } from '../utils/format';
import { RiskBadge, StatusBadge } from './ui/StatusBadge';

export function OrderTable({ orders }: { orders: Order[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-[760px] w-full border-collapse text-left">
        <thead>
          <tr className="border-b border-slate-100 bg-slate-50/80 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
            <th className="px-5 py-3.5">Order</th>
            <th className="px-5 py-3.5">Customer</th>
            <th className="px-5 py-3.5">Risk</th>
            <th className="px-5 py-3.5">Verification</th>
            <th className="px-5 py-3.5 text-right">Amount</th>
            <th className="px-5 py-3.5">Created</th>
            <th className="px-5 py-3.5"><span className="sr-only">Open order</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {orders.map((order) => (
            <tr key={order._id} className="group transition-colors hover:bg-slate-50/70">
              <td className="px-5 py-4">
                <Link
                  to={`/orders/${order._id}`}
                  className="font-semibold text-slate-800 hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  {order.externalOrderId}
                </Link>
                <p className="mt-1 text-xs text-slate-400">{order._id.slice(-8).toUpperCase()}</p>
              </td>
              <td className="px-5 py-4">
                <p className="font-medium text-slate-800">{order.customerName}</p>
                <p className="mt-1 text-xs text-slate-500">{order.phoneRaw}</p>
              </td>
              <td className="px-5 py-4">
                <div className="flex flex-col items-start gap-1">
                  <RiskBadge level={order.riskAssessment.level} />
                  <span className="text-[11px] tabular-nums text-slate-500">
                    {order.riskAssessment.score}/100
                    {order.riskAssessment.isDuplicate && ' · Duplicate'}
                  </span>
                </div>
              </td>
              <td className="px-5 py-4"><StatusBadge status={order.verificationStatus} /></td>
              <td className="px-5 py-4 text-right font-semibold tabular-nums text-slate-800">
                {formatCurrency(order.totalAmountPKR)}
              </td>
              <td className="px-5 py-4 text-xs text-slate-500">{formatDate(order.createdAt)}</td>
              <td className="px-5 py-4 text-right">
                <Link
                  aria-label={`View order ${order.externalOrderId}`}
                  to={`/orders/${order._id}`}
                  className="inline-flex size-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white hover:text-indigo-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  <ArrowUpRight aria-hidden="true" size={16} />
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function OrderTableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div aria-label="Loading orders" className="divide-y divide-slate-100">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center gap-5 px-5 py-5">
          <div className="space-y-2">
            <div className="h-3 w-28 animate-pulse rounded bg-slate-100" />
            <div className="h-2.5 w-16 animate-pulse rounded bg-slate-100" />
          </div>
          <div className="h-8 flex-1 animate-pulse rounded bg-slate-100" />
          <div className="h-7 w-24 animate-pulse rounded-full bg-slate-100" />
          <div className="h-7 w-28 animate-pulse rounded-full bg-slate-100" />
        </div>
      ))}
    </div>
  );
}
