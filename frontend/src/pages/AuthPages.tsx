import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, FlaskConical, ShieldCheck } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { Button } from '../components/ui/Button';
import { errorMessage } from '../utils/errors';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const inputClass = 'mt-1.5 block w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm text-slate-900 placeholder:text-slate-400 shadow-sm shadow-slate-950/[0.02] outline-none transition focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100';

function AuthFrame({
  mode,
  children,
}: {
  mode: 'login' | 'register';
  children: ReactNode;
}) {
  const isLogin = mode === 'login';
  return (
    <main className="flex min-h-screen bg-white">
      <section className="relative hidden w-[44%] flex-col justify-between overflow-hidden bg-navy-950 p-12 text-white lg:flex">
        <div className="absolute -right-36 -top-32 size-[520px] rounded-full border border-white/[0.06]" />
        <div className="absolute -right-20 -top-16 size-[380px] rounded-full border border-white/[0.08]" />
        <div className="relative flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-xl bg-indigo-500">
            <ShieldCheck aria-hidden="true" size={23} />
          </span>
          <span className="text-sm font-bold tracking-tight">CODGuard <span className="text-indigo-300">AI</span></span>
        </div>
        <div className="relative max-w-md">
          <span className="inline-flex items-center gap-2 rounded-full border border-indigo-300/20 bg-indigo-300/[0.08] px-3 py-1.5 text-[11px] font-medium text-indigo-100">
            <span className="size-1.5 rounded-full bg-emerald-400" />
            Merchant operations, made clearer
          </span>
          <h1 className="mt-7 text-[40px] font-semibold leading-[1.13] tracking-tight">
            More confidence in every COD order.
          </h1>
          <p className="mt-5 max-w-sm text-sm leading-7 text-slate-300">
            Review verification status, understand risk signals, and keep store knowledge close to your workflow.
          </p>
        </div>
        <p className="relative text-xs text-slate-500">CODGuard AI · Merchant console</p>
      </section>
      <section className="flex flex-1 items-center justify-center px-5 py-12 sm:px-10">
        <div className="w-full max-w-[410px]">
          <Link to="/" className="mb-10 inline-flex items-center gap-2.5 lg:hidden">
            <span className="flex size-9 items-center justify-center rounded-xl bg-navy-900 text-white">
              <ShieldCheck aria-hidden="true" size={20} />
            </span>
            <span className="text-sm font-bold text-slate-950">CODGuard <span className="text-indigo-600">AI</span></span>
          </Link>
          <div className="mb-8">
            <p className="text-xs font-semibold uppercase tracking-[0.15em] text-indigo-600">
              {isLogin ? 'Welcome back' : 'Get started'}
            </p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-950">
              {isLogin ? 'Sign in to your account' : 'Create your merchant account'}
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              {isLogin
                ? 'Access your store operations and order review queue.'
                : 'Your store workspace is created securely with your account.'}
            </p>
          </div>
          {children}
          <p className="mt-7 text-center text-sm text-slate-500">
            {isLogin ? 'New to CODGuard?' : 'Already have an account?'}{' '}
            <Link
              className="font-semibold text-indigo-700 hover:text-indigo-800"
              to={isLogin ? '/register' : '/login'}
            >
              {isLogin ? 'Create account' : 'Sign in'}
            </Link>
          </p>
          <p className="mt-10 text-center text-[11px] leading-5 text-slate-400">
            Your account is protected with secure, token-based authentication.
          </p>
        </div>
      </section>
    </main>
  );
}

export function LoginPage() {
  const { login, loginDemo } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname ?? '/';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  async function exploreDemo() {
    setError('');
    setDemoLoading(true);
    try {
      await loginDemo();
      navigate('/', { replace: true });
    } catch (requestError) {
      setError(errorMessage(requestError, 'Demo mode is unavailable. Try again later.'));
    } finally {
      setDemoLoading(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const normalizedEmail = email.trim();
    if (!emailPattern.test(normalizedEmail)) return setError('Enter a valid email address.');
    if (password.length < 6) return setError('Password must be at least 6 characters.');
    setLoading(true);
    try {
      await login({ email: normalizedEmail.toLowerCase(), password });
      navigate(redirectTo, { replace: true });
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to sign in. Try again.'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthFrame mode="login">
      <form className="space-y-5" onSubmit={submit} noValidate>
        {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-800">{error}</p>}
        <div>
          <label htmlFor="email" className="text-xs font-semibold text-slate-700">Email address</label>
          <input id="email" autoComplete="email" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} className={inputClass} placeholder="you@store.com" />
        </div>
        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="password" className="text-xs font-semibold text-slate-700">Password</label>
          </div>
          <input id="password" autoComplete="current-password" type="password" required value={password} onChange={(event) => setPassword(event.target.value)} className={inputClass} placeholder="Enter your password" />
        </div>
        <Button type="submit" className="w-full" loading={loading} icon={!loading && <ArrowRight size={16} />}>
          Sign in
        </Button>
      </form>
      <div className="mt-5 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4">
        <Button
          type="button"
          variant="primary"
          className="w-full"
          loading={demoLoading}
          onClick={() => void exploreDemo()}
          icon={!demoLoading && <FlaskConical size={16} />}
        >
          Explore Live Demo
        </Button>
        <p className="mt-2 text-center text-xs leading-5 text-indigo-800">
          Explore CODGuard AI with a preconfigured merchant account. No registration required.
        </p>
      </div>
    </AuthFrame>
  );
}

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [storeName, setStoreName] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const normalizedName = name.trim();
    if (normalizedName.length < 2) return setError('Enter your name (at least 2 characters).');
    const normalizedEmail = email.trim();
    if (!emailPattern.test(normalizedEmail)) return setError('Enter a valid email address.');
    if (password.length < 6) return setError('Password must be at least 6 characters.');
    if (storeName.trim() && storeName.trim().length < 2) return setError('Store name must be at least 2 characters.');
    if (websiteUrl.trim()) {
      try {
        const url = new URL(websiteUrl.trim());
        if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
      } catch {
        return setError('Enter a valid website URL beginning with http:// or https://.');
      }
    }

    setLoading(true);
    try {
      await register({
        name: normalizedName,
        email: normalizedEmail.toLowerCase(),
        password,
        ...(storeName.trim() ? { storeName: storeName.trim() } : {}),
        ...(websiteUrl.trim() ? { websiteUrl: websiteUrl.trim() } : {}),
      });
      navigate('/', { replace: true });
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to create your account. Try again.'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthFrame mode="register">
      <form className="space-y-4" onSubmit={submit} noValidate>
        {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-800">{error}</p>}
        <div>
          <label htmlFor="name" className="text-xs font-semibold text-slate-700">Your name</label>
          <input id="name" autoComplete="name" required value={name} onChange={(event) => setName(event.target.value)} className={inputClass} placeholder="Alex Morgan" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="storeName" className="text-xs font-semibold text-slate-700">Store name <span className="font-normal text-slate-400">optional</span></label>
            <input id="storeName" autoComplete="organization" value={storeName} onChange={(event) => setStoreName(event.target.value)} className={inputClass} placeholder="Your store" />
          </div>
          <div>
            <label htmlFor="websiteUrl" className="text-xs font-semibold text-slate-700">Website <span className="font-normal text-slate-400">optional</span></label>
            <input id="websiteUrl" type="url" autoComplete="url" value={websiteUrl} onChange={(event) => setWebsiteUrl(event.target.value)} className={inputClass} placeholder="https://store.com" />
          </div>
        </div>
        <div>
          <label htmlFor="registerEmail" className="text-xs font-semibold text-slate-700">Email address</label>
          <input id="registerEmail" autoComplete="email" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} className={inputClass} placeholder="you@store.com" />
        </div>
        <div>
          <label htmlFor="registerPassword" className="text-xs font-semibold text-slate-700">Password</label>
          <input id="registerPassword" autoComplete="new-password" type="password" required value={password} onChange={(event) => setPassword(event.target.value)} className={inputClass} placeholder="At least 6 characters" />
        </div>
        <Button type="submit" className="mt-2 w-full" loading={loading} icon={!loading && <ArrowRight size={16} />}>
          Create account
        </Button>
      </form>
    </AuthFrame>
  );
}
