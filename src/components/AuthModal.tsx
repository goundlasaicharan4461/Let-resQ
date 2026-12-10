import React, { useEffect, useState } from 'react';
import { Shield, KeyRound, Users, X } from 'lucide-react';
import { UserProfile, UserRole } from '../../shared/types/index.ts';
import { apiRequest, setAuthToken } from '../lib/api.ts';

interface AuthModalProps {
  onAuthenticated: (user: UserProfile) => void;
  onClose: () => void;
}

interface AuthStatus {
  adminClaimed: boolean;
  envPasscodeActive: boolean;
}

export const AuthModal: React.FC<AuthModalProps> = ({ onAuthenticated, onClose }) => {
  const [mode, setMode] = useState<'demo' | 'login' | 'register' | 'setup-admin'>('demo');
  const [status, setStatus] = useState<AuthStatus>({ adminClaimed: true, envPasscodeActive: false });
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<AuthStatus>('/auth/status')
      .then((s) => setStatus(s))
      .catch(() => {});
  }, []);

  async function handleDemoRole(role: UserRole) {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ user: UserProfile; token: string }>('/auth/demo-login', {
        method: 'POST',
        body: JSON.stringify({ role }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const endpoint =
        mode === 'login'
          ? '/auth/login'
          : mode === 'register'
            ? '/auth/register'
            : '/auth/setup-admin';
      const res = await apiRequest<{ user: UserProfile; token: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ name, email, password }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="resq-card w-full max-w-xl rounded-2xl p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border)] pb-4">
          <div>
            <p className="text-xs font-medium text-[var(--teal)]">Role-Based Command Access</p>
            <h2 id="auth-modal-title" className="mt-1 font-display text-2xl font-bold">
              Sign in to Let-resQ Workspace
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign-in dialog"
            className="rounded-lg border border-[var(--border)] p-2 text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="mt-5 flex flex-wrap gap-2 rounded-xl bg-[var(--surface2)] p-1.5">
          <button
            type="button"
            onClick={() => { setMode('demo'); setError(null); }}
            className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'demo' ? 'bg-[var(--teal)] text-[#061017]' : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            Demo Mode Roles
          </button>
          <button
            type="button"
            onClick={() => { setMode('login'); setError(null); }}
            className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'login' ? 'bg-[var(--teal)] text-[#061017]' : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => { setMode('register'); setError(null); }}
            className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'register' ? 'bg-[var(--teal)] text-[#061017]' : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            Register Citizen
          </button>
          {!status.adminClaimed && !status.envPasscodeActive && (
            <button
              type="button"
              onClick={() => { setMode('setup-admin'); setError(null); }}
              className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'setup-admin' ? 'bg-[var(--orange)] text-[#061017]' : 'text-[var(--orange)] hover:bg-white/5'
              }`}
            >
              Claim Admin
            </button>
          )}
        </div>

        {error && (
          <div role="alert" className="mt-4 rounded-lg border border-[var(--red)]/40 bg-[var(--red)]/10 px-4 py-2.5 text-xs text-[var(--red)]">
            {error}
          </div>
        )}

        {mode === 'demo' ? (
          <div className="mt-5 space-y-3">
            <p className="text-xs text-[var(--muted)]">
              Hackathon Demo Mode issues a signed session token for testing each RBAC tier. Server-side
              permission rules remain strictly enforced across all endpoints.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => handleDemoRole(UserRole.ADMIN)}
                className="resq-card-elevated flex flex-col items-start rounded-xl p-4 text-left hover:border-[var(--teal)]/50 cursor-pointer"
              >
                <div className="flex w-full items-center justify-between">
                  <span className="font-display text-sm font-semibold text-[var(--teal)]">ADMIN</span>
                  <Shield className="h-4 w-4 text-[var(--teal)]" aria-hidden="true" />
                </div>
                <span className="mt-1.5 text-xs text-[var(--muted)]">
                  Full command, human plan approval, demo scenarios, and audit logs.
                </span>
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={() => handleDemoRole(UserRole.RESPONDER)}
                className="resq-card-elevated flex flex-col items-start rounded-xl p-4 text-left hover:border-[var(--orange)]/50 cursor-pointer"
              >
                <div className="flex w-full items-center justify-between">
                  <span className="font-display text-sm font-semibold text-[var(--orange)]">RESPONDER</span>
                  <Users className="h-4 w-4 text-[var(--orange)]" aria-hidden="true" />
                </div>
                <span className="mt-1.5 text-xs text-[var(--muted)]">
                  Ingest sensors, report hazards, run AI Coordinator, update dispatch status.
                </span>
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={() => handleDemoRole(UserRole.LOGISTICS_MANAGER)}
                className="resq-card-elevated flex flex-col items-start rounded-xl p-4 text-left hover:border-[var(--teal)]/50 cursor-pointer"
              >
                <div className="flex w-full items-center justify-between">
                  <span className="font-display text-sm font-semibold text-[var(--text)]">LOGISTICS_MANAGER</span>
                  <KeyRound className="h-4 w-4 text-[var(--teal)]" aria-hidden="true" />
                </div>
                <span className="mt-1.5 text-xs text-[var(--muted)]">
                  Add or adjust relief inventory, resolve shortages, and coordinate vehicles.
                </span>
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={() => handleDemoRole(UserRole.PUBLIC_USER)}
                className="resq-card-elevated flex flex-col items-start rounded-xl p-4 text-left hover:border-white/30 cursor-pointer"
              >
                <div className="flex w-full items-center justify-between">
                  <span className="font-display text-sm font-semibold text-[var(--muted)]">PUBLIC_USER</span>
                  <Users className="h-4 w-4 text-[var(--muted)]" aria-hidden="true" />
                </div>
                <span className="mt-1.5 text-xs text-[var(--muted)]">
                  View public alerts, submit emergency reports, query Assistant (no admin mutations).
                </span>
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleFormSubmit} className="mt-5 space-y-4">
            {(mode === 'register' || mode === 'setup-admin') && (
              <div>
                <label htmlFor="auth-name" className="block text-xs font-medium text-[var(--muted)]">
                  Full Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Operations Commander"
                  className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3.5 py-2.5 text-sm text-[var(--text)]"
                />
              </div>
            )}
            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-[var(--muted)]">
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="operator@letresq.org"
                className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3.5 py-2.5 text-sm text-[var(--text)]"
              />
            </div>
            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium text-[var(--muted)]">
                Password / Passcode (min 8 chars)
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3.5 py-2.5 text-sm text-[var(--text)]"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-[var(--teal)] px-4 py-2.5 text-sm font-semibold text-[#061017] hover:bg-[var(--teal-dark)] hover:text-white disabled:opacity-50 cursor-pointer"
            >
              {loading
                ? 'Authenticating...'
                : mode === 'login'
                  ? 'Sign In'
                  : mode === 'register'
                    ? 'Create Citizen Account'
                    : 'Claim Administrator Account'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
