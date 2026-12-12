import { Info, Settings2, Store, UserRound } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { Card } from '../components/ui/Card';
import { PageHeader } from '../components/ui/PageHeader';
import { formatLabel } from '../utils/format';

function ReadonlyField({ label, value }: { label: string; value?: string | number | null }) {
  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-4 py-3">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{label}</p>
      <p className="mt-1.5 break-words text-sm font-medium text-slate-800">
        {value === undefined || value === null || value === '' ? 'Not configured' : value}
      </p>
    </div>
  );
}

export function SettingsPage() {
  const { user, store } = useAuth();
  const settings = store?.settings;

  return (
    <>
      <PageHeader
        title="Settings"
        description="Review the merchant and store configuration returned by your account endpoint."
      />
      <div className="mb-5 flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
        <Info aria-hidden="true" className="mt-0.5 shrink-0 text-amber-700" size={17} />
        <p className="text-xs leading-5">
          Settings are read-only because the current backend does not expose a store update endpoint. No local-only changes are presented as saved configuration.
        </p>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Card className="p-5 sm:p-6">
          <div className="mb-5 flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><UserRound size={18} /></span>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Merchant account</h2>
              <p className="mt-1 text-xs text-slate-500">Authenticated profile</p>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <ReadonlyField label="Name" value={user?.name} />
            <ReadonlyField label="Email" value={user?.email} />
            <ReadonlyField label="Role" value={user?.role ? formatLabel(user.role) : undefined} />
            <ReadonlyField label="Store ID" value={user?.storeId} />
          </div>
        </Card>

        <Card className="p-5 sm:p-6">
          <div className="mb-5 flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-sky-50 text-sky-600"><Store size={18} /></span>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Store profile</h2>
              <p className="mt-1 text-xs text-slate-500">Store information returned by /api/auth/me</p>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <ReadonlyField label="Store name" value={store?.name} />
            <ReadonlyField label="Domain" value={store?.domain} />
            <ReadonlyField label="Website URL" value={store?.websiteUrl} />
            <ReadonlyField label="WhatsApp mode" value={store?.settings?.whatsappMode ? formatLabel(store.settings.whatsappMode) : undefined} />
          </div>
        </Card>

        <Card className="p-5 sm:p-6 xl:col-span-2">
          <div className="mb-5 flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-violet-50 text-violet-600"><Settings2 size={18} /></span>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Operational configuration</h2>
              <p className="mt-1 text-xs text-slate-500">Values are displayed only when supplied by the backend.</p>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <ReadonlyField label="High-value threshold (PKR)" value={settings?.highValueThresholdPKR} />
            <ReadonlyField label="Duplicate window (hours)" value={settings?.duplicateWindowHours} />
            <ReadonlyField label="Maximum follow-ups" value={settings?.maxFollowUps} />
            <ReadonlyField label="Follow-up interval (minutes)" value={settings?.followUpIntervalMinutes} />
          </div>
        </Card>
      </div>
    </>
  );
}
