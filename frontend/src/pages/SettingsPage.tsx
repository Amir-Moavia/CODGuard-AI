import { useEffect, useState, type FormEvent } from 'react';
import { Settings2, Store, UserRound } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { Card } from '../components/ui/Card';
import { PageHeader } from '../components/ui/PageHeader';
import { formatLabel } from '../utils/format';
import { updateStoreSettings } from '../api/store';
import { Button } from '../components/ui/Button';
import { errorMessage } from '../utils/errors';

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
  const { user, store, retrySession } = useAuth();
  const settings = store?.settings;
  const [name, setName] = useState(store?.name ?? '');
  const [websiteUrl, setWebsiteUrl] = useState(store?.websiteUrl ?? '');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setName(store?.name ?? '');
    setWebsiteUrl(store?.websiteUrl ?? '');
  }, [store?.name, store?.websiteUrl]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setNotice('');
    setError('');
    try {
      await updateStoreSettings({ name: name.trim(), websiteUrl: websiteUrl.trim() });
      retrySession();
      setNotice('Store profile updated.');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Store settings could not be updated.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Settings"
        description="Review the merchant and store configuration returned by your account endpoint."
      />
      {notice && <p role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
      {error && <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      {!user?.isDemo && (
        <Card className="mb-5 p-5 sm:p-6">
          <form onSubmit={submit} className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <div>
              <label htmlFor="store-name" className="text-xs font-semibold text-slate-700">Store name</label>
              <input id="store-name" value={name} onChange={(event) => setName(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm" minLength={2} maxLength={120} />
            </div>
            <div>
              <label htmlFor="store-url" className="text-xs font-semibold text-slate-700">Website URL</label>
              <input id="store-url" type="url" value={websiteUrl} onChange={(event) => setWebsiteUrl(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm" placeholder="https://store.example" />
            </div>
            <Button type="submit" loading={saving}>Save profile</Button>
          </form>
        </Card>
      )}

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
