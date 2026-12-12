import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { LoadingScreen } from '../components/LoadingScreen';
import { ErrorState } from '../components/ui/Feedback';
import { Button } from '../components/ui/Button';

function SessionRecovery() {
  const { sessionError, retrySession, logout } = useAuth();
  if (!sessionError) return null;

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-5">
      <div className="w-full max-w-lg">
        <ErrorState message={sessionError} onRetry={retrySession} />
        <div className="mt-4 flex justify-center">
          <Button variant="ghost" onClick={logout}>Sign out</Button>
        </div>
      </div>
    </main>
  );
}

export function ProtectedRoute() {
  const { user, loading, sessionError } = useAuth();
  const location = useLocation();

  if (loading) return <LoadingScreen label="Checking your session" />;
  if (sessionError) return <SessionRecovery />;
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  return <Outlet />;
}

export function GuestRoute() {
  const { user, loading, sessionError } = useAuth();
  if (loading) return <LoadingScreen label="Checking your session" />;
  if (sessionError) return <SessionRecovery />;
  if (user) return <Navigate to="/" replace />;
  return <Outlet />;
}
