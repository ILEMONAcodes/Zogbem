'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { BRAND_CONFIG } from '@/config/brand';
import { BrandWordmark } from '@/components/ui/BrandWordmark';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { StatusIndicator } from '@/components/ui/StatusIndicator';
import { SurfaceCard } from '@/components/ui/SurfaceCard';
import { PilotMapShell } from '@/components/map/PilotMapShell';
import type { AccountStatus, AppRole, RiderApprovalStatus } from '@/types/database';

export interface RiderInitialState {
  dbConfigured: boolean;
  isAuthenticated: boolean;
  role: AppRole | null;
  accountStatus: AccountStatus | null;
  fullName: string | null;
  approvalStatus: RiderApprovalStatus | null;
  plateNumber: string | null;
  isOnline: boolean;
}

interface RiderShellProps {
  initialState: RiderInitialState;
}

export function RiderShell({ initialState }: RiderShellProps) {
  const router = useRouter();
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'warning' | 'danger';
    message: string;
  } | null>(null);

  // Login form state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Invitation-gated registration form state
  const [invitationCode, setInvitationCode] = useState('');
  const [regFullName, setRegFullName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ZOGBEM',
        },
        body: JSON.stringify({
          email: loginEmail,
          password: loginPassword,
          portal: 'rider',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          tone: res.status === 503 ? 'warning' : 'danger',
          message: data.error || 'Rider sign-in failed.',
        });
        return;
      }
      router.refresh();
    } catch {
      setFeedback({
        tone: 'danger',
        message: 'Network error while signing in.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/auth/rider-register', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ZOGBEM',
        },
        body: JSON.stringify({
          invitationCode,
          fullName: regFullName,
          phone: regPhone,
          email: regEmail,
          password: regPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          tone: res.status === 503 ? 'warning' : 'danger',
          message: data.error || 'Invitation registration failed.',
        });
        return;
      }
      setFeedback({
        tone: 'success',
        message:
          data.message ||
          'Registration submitted. Wait for administrator approval before signing in.',
      });
      setAuthTab('login');
      setLoginEmail(regEmail);
    } catch {
      setFeedback({
        tone: 'danger',
        message: 'Network error during rider onboarding.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    setBusy(true);
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'X-Requested-With': 'ZOGBEM' },
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const isRiderRole =
    initialState.isAuthenticated &&
    initialState.role === 'rider' &&
    initialState.accountStatus === 'active';
  const isApprovedRider = isRiderRole && initialState.approvalStatus === 'approved';

  return (
    <div className="min-h-screen bg-canvas pb-12">
      {/* Top Bar: 3-zone contract; NEVER links to /admin */}
      <header className="sticky top-0 z-30 border-b border-hairline bg-surface/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-8 px-4 sm:h-16 sm:px-6 lg:px-8">
          <BrandWordmark href="/rider" />

          <nav
            aria-label="Rider navigation"
            className="hidden items-center gap-6 text-sm font-medium text-ink-muted md:flex"
          >
            <Link
              href="/rider"
              className="whitespace-nowrap shrink-0 text-brand-navy"
            >
              Rider Workspace
            </Link>
            <Link
              href="/"
              className="whitespace-nowrap shrink-0 transition-colors hover:text-brand-navy"
            >
              Customer App
            </Link>
          </nav>

          <div className="shrink-0">
            {initialState.isAuthenticated ? (
              <Button variant="secondary" onClick={handleSignOut} disabled={busy}>
                Sign Out
              </Button>
            ) : (
              <Button
                variant="primary"
                onClick={() =>
                  setAuthTab(authTab === 'login' ? 'register' : 'login')
                }
              >
                {authTab === 'login' ? 'Use Invitation' : 'Rider Sign In'}
              </Button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <section className="mb-8 rounded-xl bg-brand-navy px-6 py-7 text-white sm:px-8">
          <p className="text-xs font-medium text-brand-amber">
            {BRAND_CONFIG.pilotArea.city} Rider Portal · Invitation &amp; Approval Required
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-balance sm:text-3xl">
            Okada Rider Operations Shell
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/80">
            Riders must onboard with an administrator-issued invitation and receive formal
            approval before viewing notified ride requests or submitting fare offers.
          </p>
        </section>

        {!initialState.dbConfigured && (
          <div className="mb-6 rounded-xl border border-hairline bg-surface p-4">
            <StatusIndicator
              tone="warning"
              label="Supabase Auth not configured"
              detail="Configure the Supabase connection variables from .env.example in your local environment to enable rider sign-in and invitation verification."
            />
          </div>
        )}

        {/* Unauthenticated: Sign In or Invitation-Gated Onboarding */}
        {!initialState.isAuthenticated && (
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <SurfaceCard
                title={
                  authTab === 'login'
                    ? 'Rider Sign In'
                    : 'Register with Admin Invitation'
                }
                description={
                  authTab === 'login'
                    ? 'Sign in with your Supabase Auth rider credentials.'
                    : 'Enter the single-use invitation code issued by a ZOGBEM administrator.'
                }
                action={
                  <div className="flex items-center gap-1 rounded-lg bg-canvas p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setAuthTab('login');
                        setFeedback(null);
                      }}
                      className={`min-h-[36px] rounded-md px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                        authTab === 'login'
                          ? 'bg-surface text-brand-navy shadow-xs'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      Sign In
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthTab('register');
                        setFeedback(null);
                      }}
                      className={`min-h-[36px] rounded-md px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                        authTab === 'register'
                          ? 'bg-surface text-brand-navy shadow-xs'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      Invitation
                    </button>
                  </div>
                }
              >
                {authTab === 'login' ? (
                  <form onSubmit={handleLogin} className="space-y-4">
                    <FormField
                      id="rider-email"
                      label="Email address"
                      type="email"
                      autoComplete="email"
                      required
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="rider@example.com"
                    />
                    <FormField
                      id="rider-password"
                      label="Password"
                      type="password"
                      autoComplete="current-password"
                      required
                      minLength={8}
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                    />
                    <Button
                      type="submit"
                      variant="primary"
                      size="lg"
                      fullWidth
                      disabled={busy}
                    >
                      {busy ? 'Verifying...' : 'Sign In to Rider Portal'}
                    </Button>
                  </form>
                ) : (
                  <form onSubmit={handleRegister} className="space-y-4">
                    <FormField
                      id="rider-invite-code"
                      label="Administrator invitation code"
                      required
                      value={invitationCode}
                      onChange={(e) => setInvitationCode(e.target.value)}
                      placeholder="Enter single-use invitation code"
                      helperText="Verified server-side against unexpired, unredeemed invitations."
                    />
                    <FormField
                      id="rider-full-name"
                      label="Full name"
                      required
                      value={regFullName}
                      onChange={(e) => setRegFullName(e.target.value)}
                      placeholder="Full legal name"
                    />
                    <FormField
                      id="rider-phone"
                      label="Phone number"
                      type="tel"
                      required
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      placeholder="+234..."
                    />
                    <FormField
                      id="rider-reg-email"
                      label="Email address"
                      type="email"
                      required
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="rider@example.com"
                    />
                    <FormField
                      id="rider-reg-password"
                      label="Create password"
                      type="password"
                      required
                      minLength={8}
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                    />
                    <Button
                      type="submit"
                      variant="accent"
                      size="lg"
                      fullWidth
                      disabled={busy}
                    >
                      {busy ? 'Validating invitation...' : 'Submit for Approval'}
                    </Button>
                  </form>
                )}

                {feedback && (
                  <div className="mt-4 border-t border-hairline pt-4">
                    <StatusIndicator
                      tone={feedback.tone}
                      label={
                        feedback.tone === 'success'
                          ? 'Submitted'
                          : feedback.tone === 'warning'
                            ? 'Configuration Notice'
                            : 'Access Blocked'
                      }
                      detail={feedback.message}
                    />
                  </div>
                )}
              </SurfaceCard>
            </div>

            <div className="space-y-6 lg:col-span-6">
              <SurfaceCard
                title="Rider Access Safeguards"
                description="Server-verified security rules active in Stage 1."
              >
                <ul className="space-y-3 text-sm text-ink-muted">
                  <li className="border-b border-hairline pb-3">
                    <strong className="font-semibold text-ink">Invitation-gated signup:</strong>{' '}
                    Public self-registration without an administrator-issued invitation is rejected on the server.
                  </li>
                  <li className="border-b border-hairline pb-3">
                    <strong className="font-semibold text-ink">Mandatory approval gate:</strong>{' '}
                    Newly registered riders remain in pending approval until verified by an active administrator.
                  </li>
                  <li>
                    <strong className="font-semibold text-ink">Scoped request visibility:</strong>{' '}
                    Row Level Security restricts approved riders strictly to requests notified or matched to them.
                  </li>
                </ul>
              </SurfaceCard>

              <SurfaceCard
                title={`${BRAND_CONFIG.pilotArea.city} Pilot Coverage`}
                description="Okada-only operational map viewport."
              >
                <PilotMapShell heightClass="h-64" />
              </SurfaceCard>
            </div>
          </div>
        )}

        {/* Authenticated but wrong role */}
        {initialState.isAuthenticated && !isRiderRole && (
          <SurfaceCard
            title="Rider Portal Access Restricted"
            description="Your signed-in account does not hold an active rider role."
          >
            <StatusIndicator
              tone="danger"
              label="Role mismatch"
              detail="Sign out and log in with an approved rider account."
            />
          </SurfaceCard>
        )}

        {/* Authenticated Rider awaiting approval / suspended / rejected */}
        {isRiderRole && !isApprovedRider && (
          <SurfaceCard
            title="Rider Approval Required"
            description={`Signed in as ${initialState.fullName ?? 'Rider'}.`}
          >
            <div className="space-y-4">
              <StatusIndicator
                tone={
                  initialState.approvalStatus === 'pending_approval'
                    ? 'warning'
                    : 'danger'
                }
                label={`Approval status: ${initialState.approvalStatus ?? 'unverified'}`}
                detail="You cannot view ride requests or go online until an administrator approves your rider account."
              />
            </div>
          </SurfaceCard>
        )}

        {/* Authenticated & Approved Rider Shell */}
        {isApprovedRider && (
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
            <div className="space-y-6 lg:col-span-7">
              <SurfaceCard
                title="Assigned & Notified Requests"
                description="Strict RLS ensures you only see ride requests explicitly notified or matched to you."
              >
                <EmptyState
                  title="Dispatch and negotiation launch in Stage 2"
                  description="Your rider approval is verified on the server. Live ride notifications and fare counter-offers will appear here once Stage 2 matching is enabled."
                />
              </SurfaceCard>
            </div>

            <div className="space-y-6 lg:col-span-5">
              <SurfaceCard
                title="Rider Profile"
                description="Server-verified rider credentials."
              >
                <StatusIndicator
                  tone="success"
                  label="Approved okada rider"
                  detail={initialState.fullName ?? 'Verified rider'}
                />
                <dl className="mt-4 space-y-2 border-t border-hairline pt-3 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-ink-muted">Vehicle Type</dt>
                    <dd className="font-medium text-ink">Okada</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-ink-muted">Plate Number</dt>
                    <dd className="font-mono text-ink">
                      {initialState.plateNumber ?? 'Not assigned'}
                    </dd>
                  </div>
                </dl>
              </SurfaceCard>

              <SurfaceCard title="Pilot Area Map">
                <PilotMapShell heightClass="h-64" />
              </SurfaceCard>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
