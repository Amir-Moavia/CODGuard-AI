import {
  Activity,
  BookOpenText,
  ChevronDown,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldCheck,
  Store,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Button } from './ui/Button';

const navigation = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/orders', label: 'Orders', icon: ClipboardList },
  { to: '/review', label: 'Human review', icon: Activity },
  { to: '/knowledge', label: 'Store knowledge', icon: BookOpenText },
  { to: '/settings', label: 'Settings', icon: Store },
];

const pageTitles: Record<string, string> = {
  '/': 'Overview',
  '/orders': 'Orders',
  '/review': 'Human review',
  '/knowledge': 'Store knowledge',
  '/settings': 'Settings',
};

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('') || 'M';
}

export function AppShell() {
  const { user, store, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const title = location.pathname.startsWith('/orders/')
    ? 'Order details'
    : pageTitles[location.pathname] ?? 'CODGuard';

  function signOut() {
    logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      {mobileOpen && (
        <button
          aria-label="Close navigation"
          className="fixed inset-0 z-30 bg-slate-950/50 md:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[258px] flex-col bg-navy-950 text-white shadow-xl shadow-navy-950/10 transition-transform md:translate-x-0 ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}
      >
        {user?.isDemo && (
          <div className="mx-4 mt-4 rounded-xl border border-amber-300/30 bg-amber-400/10 px-3 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-amber-300">DEMO ENVIRONMENT</p>
            <p className="mt-1 text-[11px] leading-4 text-amber-100/80">Sample merchant data · actions are isolated</p>
          </div>
        )}
        <div className="flex h-[76px] items-center justify-between border-b border-white/10 px-6">
          <NavLink to="/" className="flex items-center gap-3" onClick={() => setMobileOpen(false)}>
            <span className="flex size-10 items-center justify-center rounded-xl bg-indigo-500 text-white shadow-lg shadow-indigo-950/30">
              <ShieldCheck aria-hidden="true" size={22} />
            </span>
            <span>
              <span className="block text-sm font-bold tracking-tight">CODGuard <span className="text-indigo-300">AI</span></span>
              <span className="mt-0.5 block text-[10px] font-medium uppercase tracking-[0.16em] text-slate-400">Merchant console</span>
            </span>
          </NavLink>
          <button
            aria-label="Close menu"
            className="rounded-lg p-2 text-slate-400 hover:bg-white/10 md:hidden"
            onClick={() => setMobileOpen(false)}
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-4 pt-7">
          <p className="mb-3 px-3 text-[10px] font-bold uppercase tracking-[0.17em] text-slate-500">Workspace</p>
          <nav aria-label="Main navigation" className="space-y-1">
            {navigation.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                  isActive
                    ? 'bg-white/10 text-white shadow-inner shadow-white/[0.03]'
                    : 'text-slate-400 hover:bg-white/[0.06] hover:text-slate-100'
                }`}
              >
                <Icon aria-hidden="true" size={17} strokeWidth={1.8} />
                {label}
                {label === 'Human review' && (
                  <span className="ml-auto rounded-full bg-indigo-400/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-200">Queue</span>
                )}
              </NavLink>
            ))}
          </nav>
        </div>

        <div className="mt-auto border-t border-white/10 p-4">
          <div className="mb-3 rounded-xl border border-white/10 bg-white/[0.04] p-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <Store size={14} className="text-indigo-300" />
              <span className="truncate">{store?.name || 'Store not connected'}</span>
            </div>
            <p className="mt-1 truncate pl-[22px] text-[10px] text-slate-500">{store?.domain || 'Merchant workspace'}</p>
          </div>
          <button
            onClick={signOut}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-medium text-slate-400 hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            <LogOut aria-hidden="true" size={16} />
            Sign out
          </button>
        </div>
      </aside>

      <div className="min-h-screen md:pl-[258px]">
        <header className="sticky top-0 z-20 flex h-[76px] items-center justify-between border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur md:px-8">
          <div className="flex items-center gap-3">
            <button
              aria-label="Open menu"
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 md:hidden"
              onClick={() => setMobileOpen(true)}
            >
              <Menu size={20} />
            </button>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">Merchant workspace</p>
              <h2 className="mt-0.5 text-sm font-semibold text-slate-900">{title}</h2>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {user?.isDemo && (
              <span className="hidden items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-amber-700 sm:inline-flex">
                DEMO ENVIRONMENT
              </span>
            )}
            {store?.settings?.whatsappMode && (
              <span className="hidden items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-semibold text-slate-600 sm:inline-flex">
                <span className={`size-1.5 rounded-full ${store.settings.whatsappMode === 'CLOUD_API' ? 'bg-emerald-500' : 'bg-amber-400'}`} />
                {store.settings.whatsappMode === 'CLOUD_API' ? 'Live channel' : 'Simulator'}
              </span>
            )}
            <div className="hidden text-right sm:block">
              <p className="text-xs font-semibold text-slate-800">{user?.name}</p>
              <p className="mt-0.5 text-[10px] text-slate-400">{user?.email}</p>
            </div>
            <div className="flex size-9 items-center justify-center rounded-xl bg-indigo-50 text-xs font-bold text-indigo-700" aria-label={`${user?.name} account`}>
              {initials(user?.name ?? '')}
            </div>
            <Button
              aria-label="Account options"
              variant="ghost"
              className="hidden min-h-8 px-1.5 text-slate-400 sm:inline-flex"
              onClick={signOut}
              icon={<ChevronDown size={15} />}
            />
          </div>
        </header>
        <main className="mx-auto max-w-[1480px] px-4 py-6 md:px-8 md:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
