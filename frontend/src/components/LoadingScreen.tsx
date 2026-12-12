import { LoaderCircle, ShieldCheck } from 'lucide-react';

export function LoadingScreen({ label = 'Loading CODGuard' }: { label?: string }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-6">
      <div className="flex items-center gap-3 text-sm font-medium text-slate-600">
        <span className="flex size-11 items-center justify-center rounded-2xl bg-navy-900 text-white">
          <ShieldCheck aria-hidden="true" size={22} />
        </span>
        <span className="flex items-center gap-2">
          <LoaderCircle aria-hidden="true" className="animate-spin text-indigo-600" size={16} />
          {label}
        </span>
      </div>
    </main>
  );
}
