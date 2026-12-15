import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { ArrowRight, AlertCircle, KeyRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { isSupabaseConfigured } from '../services/supabaseAdapter';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import { BrandMark } from '../components/common/BrandMark';
import { ThemeToggle } from '../components/common/ThemeToggle';
import { cn } from '../utils/cn';

const CHARTER_ITEMS = [
  {
    code: '01',
    title: 'Share Capital Ledger',
    detail: 'Every member contribution, share count, and year-end dividend weight recorded in one open book.',
  },
  {
    code: '02',
    title: 'Exact Monthly Interest Engine',
    detail: 'Automated monthly billing cycles, payment allocation logs, and real-time payoff breakdowns.',
  },
  {
    code: '03',
    title: 'Co-Maker Governance',
    detail: 'Digital guarantor consent and treasurer review queues before funds leave the shared pool.',
  },
];

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    currentUser,
    isAuthenticated,
    loginWithUsername,
    registerWithUsername,
    loginWithGoogle,
    switchDemoUser,
  } = useAuth();
  const { showToast } = useToast();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // If already authenticated, redirect to target or home
  useEffect(() => {
    if (isAuthenticated && currentUser) {
      const from = (location.state as any)?.from?.pathname || '/';
      navigate(from, { replace: true });
    }
  }, [isAuthenticated, currentUser, navigate, location]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanUsername = username.trim();
    if (!cleanUsername) {
      setError('Username is required.');
      return;
    }

    if (mode === 'register') {
      const cleanFullName = fullName.trim();
      if (!cleanFullName) {
        setError('Full Name is required for new registration.');
        return;
      }
    }

    if (!password) {
      setError('Password is required.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        const result = await loginWithUsername(cleanUsername, password);
        if (result.success) {
          showToast(`Welcome back, @${cleanUsername}!`, 'success');
          navigate('/');
        } else {
          setError(result.error || 'Invalid credentials.');
        }
      } else {
        const result = await registerWithUsername(cleanUsername, fullName.trim(), password);
        if (result.success) {
          showToast(`Account created successfully! Welcome, ${fullName.trim()}.`, 'success');
          navigate('/');
        } else {
          setError(result.error || 'Failed to create account.');
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Authentication failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      const result = await loginWithGoogle();
      if (result.success) {
        if (import.meta.env.MODE !== 'test' && isSupabaseConfigured()) {
          showToast('Redirecting to Google sign-in...', 'info');
        } else {
          showToast('Signed in with Google!', 'success');
          navigate('/');
        }
      } else {
        setError(result.error || 'Google login failed.');
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to authenticate with Google.');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoSwitch = (userId: string, name: string) => {
    setError(null);
    switchDemoUser(userId);
    showToast(`Switched active session to ${name}`, 'success');
    navigate('/');
  };

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 grid grid-cols-1 lg:grid-cols-12 transition-colors">
      {/* Left Editorial Ledger Column (Desktop Masthead) */}
      <aside className="hidden lg:flex lg:col-span-5 xl:col-span-5 relative flex-col justify-between bg-emerald-900 dark:bg-emerald-950 text-paper p-10 xl:p-12 overflow-hidden border-r border-emerald-800/80">
        <div className="absolute inset-0 ledger-grid-pattern pointer-events-none" aria-hidden="true" />

        {/* Top Seal */}
        <div className="relative z-10 flex items-center gap-3">
          <BrandMark size="md" tone="ivory" />
          <div>
            <div className="font-display text-xl font-semibold tracking-[-0.02em] leading-none text-paper">
              Huluga
            </div>
            <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-emerald-200/80 mt-1">
              Community Cooperative Treasury
            </div>
          </div>
        </div>

        {/* Editorial Headline & Ledger Charter */}
        <div className="relative z-10 my-auto py-10 space-y-8">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.12em] text-amber-300">
              <span className="w-5 h-px bg-amber-300/80" aria-hidden="true" />
              <span>Member Capital &amp; Lending Book</span>
            </div>
            <h2 className="font-display text-4xl xl:text-[42px] font-medium leading-[1.12] tracking-[-0.02em] text-paper">
              Shared capital, kept in the open.
            </h2>
            <p className="text-sm text-emerald-100/80 leading-relaxed max-w-md">
              A clear working ledger for community fund treasurers and borrowing members—built for transparent share accounting, fair interest tracking, and accountable approvals.
            </p>
          </div>

          <div className="border-t border-paper/15 divide-y divide-paper/15">
            {CHARTER_ITEMS.map((item) => (
              <div key={item.code} className="py-4 flex items-start gap-4">
                <span className="font-mono text-xs font-semibold text-amber-300 pt-0.5 shrink-0">
                  {item.code}
                </span>
                <div>
                  <div className="text-sm font-semibold text-paper leading-snug">
                    {item.title}
                  </div>
                  <p className="text-xs text-emerald-100/75 leading-relaxed mt-0.5">
                    {item.detail}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer Note */}
        <div className="relative z-10 flex items-center justify-between text-[11px] font-mono text-emerald-200/70 pt-4 border-t border-paper/15">
          <span>PHP (₱) DENOMINATED LEDGER</span>
          <span>SECURE MEMBER ACCESS</span>
        </div>
      </aside>

      {/* Right Authentication Surface */}
      <main className="lg:col-span-7 xl:col-span-7 relative flex flex-col justify-between p-5 sm:p-8 lg:p-12">
        {/* Top Utility Row */}
        <div className="flex items-center justify-between">
          {/* Mobile Brand Header */}
          <div className="flex lg:hidden items-center gap-2.5">
            <BrandMark size="sm" />
            <div>
              <div className="font-display font-semibold text-lg leading-none text-zinc-900 dark:text-zinc-50">
                Huluga
              </div>
              <div className="text-[10px] font-mono uppercase tracking-[0.12em] text-zinc-500 dark:text-zinc-400">
                Fund &amp; Loans
              </div>
            </div>
          </div>

          <div className="hidden lg:block text-xs font-mono uppercase tracking-[0.1em] text-zinc-400 dark:text-zinc-500">
            Member &amp; Treasurer Portal
          </div>

          <ThemeToggle />
        </div>

        {/* Centered Auth Ledger Panel */}
        <div className="w-full max-w-[420px] mx-auto my-auto py-8 space-y-6">
          <div className="space-y-1.5">
            <h1 className="font-display text-3xl font-semibold tracking-[-0.02em] text-zinc-900 dark:text-zinc-50">
              {mode === 'login' ? 'Sign in to Huluga' : 'Open a member account'}
            </h1>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400">
              Community Fund &amp; Member Loan Management
            </p>
          </div>

          {/* Main Auth Card */}
          <div className="rounded-xl border border-zinc-200/95 dark:border-zinc-800 bg-paper dark:bg-zinc-900 shadow-card p-6 sm:p-7">
            {/* Underline Mode Switch Tabs */}
            <div className="flex border-b border-zinc-200 dark:border-zinc-800 mb-6 -mx-6 sm:-mx-7 px-6 sm:px-7">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                data-testid="tab-login"
                className={cn(
                  'flex-1 pb-3 text-xs font-semibold uppercase tracking-[0.06em] transition-colors text-center select-none border-b-2 -mb-px',
                  mode === 'login'
                    ? 'border-emerald-700 text-zinc-950 dark:border-emerald-400 dark:text-zinc-50'
                    : 'border-transparent text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                )}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                data-testid="tab-register"
                className={cn(
                  'flex-1 pb-3 text-xs font-semibold uppercase tracking-[0.06em] transition-colors text-center select-none border-b-2 -mb-px',
                  mode === 'register'
                    ? 'border-emerald-700 text-zinc-950 dark:border-emerald-400 dark:text-zinc-50'
                    : 'border-transparent text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                )}
              >
                Create Account
              </button>
            </div>

            {error && (
              <div
                role="alert"
                className="mb-4 p-3 rounded-md bg-rose-50 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/60 text-xs text-rose-800 dark:text-rose-300 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                <span>{error}</span>
              </div>
            )}

            {/* Form */}
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              {mode === 'register' && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="fullName"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Full Name
                  </label>
                  <input
                    id="fullName"
                    type="text"
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Juan Dela Cruz"
                    data-testid="input-fullname"
                    className="w-full px-3 py-2.5 text-sm rounded-md border border-zinc-300 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-850 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700/30 focus-visible:border-emerald-700 dark:focus-visible:border-emerald-400 transition-colors"
                    required
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="username"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Username
                </label>
                <input
                  id="username"
                  type="text"
                  autoCapitalize="none"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. maria or juan"
                  data-testid="input-username"
                  className="w-full px-3 py-2.5 text-sm font-mono rounded-md border border-zinc-300 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-850 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700/30 focus-visible:border-emerald-700 dark:focus-visible:border-emerald-400 transition-colors"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="password"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Password
                  </label>
                  <span className="text-[11px] text-zinc-400">
                    {mode === 'login' ? 'Issued or chosen password' : 'Minimum 6 characters'}
                  </span>
                </div>
                <input
                  id="password"
                  type="password"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  data-testid="input-password"
                  className="w-full px-3 py-2.5 text-sm font-mono rounded-md border border-zinc-300 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-850 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700/30 focus-visible:border-emerald-700 dark:focus-visible:border-emerald-400 transition-colors"
                  required
                />
              </div>

              <Button
                type="submit"
                variant="primary"
                size="md"
                className="w-full mt-2 py-2.5"
                isLoading={loading}
                data-testid="submit-auth-button"
                icon={<ArrowRight className="w-4 h-4" />}
                iconPosition="right"
              >
                {mode === 'login' ? 'Sign In to Huluga' : 'Create Member Account'}
              </Button>
            </form>

            {/* Social Divider */}
            <div className="relative my-6">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-zinc-200 dark:border-zinc-800" />
              </div>
              <div className="relative flex justify-center text-[11px] font-mono uppercase tracking-wider">
                <span className="bg-paper dark:bg-zinc-900 px-2.5 text-zinc-400 select-none">
                  or
                </span>
              </div>
            </div>

            {/* Google Login Button */}
            <Button
              type="button"
              variant="outline"
              size="md"
              className="w-full py-2.5"
              onClick={handleGoogleLogin}
              disabled={loading}
              data-testid="google-login-button"
              icon={
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                  />
                </svg>
              }
            >
              Continue with Google
            </Button>
          </div>

          {/* Local Testing Quick Access (hidden when Supabase is active) */}
          {(import.meta.env.MODE === 'test' || !isSupabaseConfigured()) && (
            <div className="rounded-lg border border-zinc-200/90 dark:border-zinc-800 bg-zinc-100/75 dark:bg-zinc-900/50 p-4">
              <div className="flex items-center gap-1.5 mb-1.5 text-[11px] font-mono font-semibold uppercase tracking-[0.08em] text-zinc-500 dark:text-zinc-400">
                <KeyRound className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Local Testing Quick Access</span>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-3 leading-relaxed">
                Instant 1-click login using pre-seeded local test accounts.
              </p>

              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  onClick={() => handleDemoSwitch('user-1', 'Maria Santos (Treasurer)')}
                  data-testid="demo-maria-button"
                  className="flex items-center justify-between p-2.5 rounded-md border border-zinc-200 dark:border-zinc-700/80 bg-paper dark:bg-zinc-850 hover:border-emerald-600 dark:hover:border-emerald-500 transition-colors text-left"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 flex items-center justify-center font-mono font-bold text-xs shrink-0">
                      MS
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 leading-tight">
                        Maria Santos
                      </div>
                      <div className="text-[11px] text-zinc-500 font-mono">@maria</div>
                    </div>
                  </div>
                  <Badge variant="emerald" size="sm" dot className="font-semibold text-[10px]">
                    Treasurer
                  </Badge>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Quiet Footer */}
        <div className="text-center lg:text-left text-[11px] text-zinc-400 dark:text-zinc-500">
          Need an account? Contact your cooperative treasurer to enroll your member profile.
        </div>
      </main>
    </div>
  );
};
