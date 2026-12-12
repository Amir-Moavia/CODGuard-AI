import { lazy, Suspense } from 'react';
import { AlertTriangle, ArrowLeft, ShieldCheck } from 'lucide-react';
import { Link, Route, Routes } from 'react-router-dom';
import { GuestRoute, ProtectedRoute } from './auth/RouteGuards';
import { AppShell } from './components/AppShell';
import { LoadingScreen } from './components/LoadingScreen';
import { Button } from './components/ui/Button';

const DashboardPage = lazy(() => import('./pages/DashboardPage').then((module) => ({ default: module.DashboardPage })));
const KnowledgePage = lazy(() => import('./pages/KnowledgePage').then((module) => ({ default: module.KnowledgePage })));
const LoginPage = lazy(() => import('./pages/AuthPages').then((module) => ({ default: module.LoginPage })));
const RegisterPage = lazy(() => import('./pages/AuthPages').then((module) => ({ default: module.RegisterPage })));
const OrderDetailPage = lazy(() => import('./pages/OrderDetailPage').then((module) => ({ default: module.OrderDetailPage })));
const OrdersPage = lazy(() => import('./pages/OrdersPage').then((module) => ({ default: module.OrdersPage })));
const ReviewPage = lazy(() => import('./pages/ReviewPage').then((module) => ({ default: module.ReviewPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((module) => ({ default: module.SettingsPage })));

function NotFoundPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-5">
      <div className="max-w-md text-center">
        <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
          <AlertTriangle size={22} />
        </span>
        <h1 className="mt-5 text-2xl font-bold text-slate-950">Page not found</h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">The page may have moved or the address may be incorrect.</p>
        <Link to="/" className="mt-6 inline-flex">
          <Button icon={<ArrowLeft size={15} />}>Back to dashboard</Button>
        </Link>
        <p className="mt-7 inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          <ShieldCheck size={13} /> CODGuard AI
        </p>
      </div>
    </main>
  );
}

export default function App() {
  return (
    <Suspense fallback={<LoadingScreen label="Loading workspace" />}>
      <Routes>
        <Route element={<GuestRoute />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
        </Route>
        <Route element={<ProtectedRoute />}>
          <Route element={<AppShell />}>
            <Route index element={<DashboardPage />} />
            <Route path="/orders" element={<OrdersPage />} />
            <Route path="/orders/:orderId" element={<OrderDetailPage />} />
            <Route path="/review" element={<ReviewPage />} />
            <Route path="/knowledge" element={<KnowledgePage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}
