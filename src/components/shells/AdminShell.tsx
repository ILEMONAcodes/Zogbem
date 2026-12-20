'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import {
  ClipboardList,
  Compass,
  LayoutDashboard,
  MapPinned,
  Settings,
  ShieldAlert,
  UserPlus,
} from 'lucide-react';
import { BRAND_CONFIG } from '@/config/brand';
import { BrandWordmark } from '@/components/ui/BrandWordmark';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { StatusIndicator } from '@/components/ui/StatusIndicator';
import { SurfaceCard } from '@/components/ui/SurfaceCard';
import { PilotMapShell } from '@/components/map/PilotMapShell';

export interface AdminInitialCounts {
  zones: number;
  landmarks: number;
  invitations: number;
  riders: number;
  directionalRoutePrices: number;
  directionalZonePrices: number;
  adminAuditLogs: number;
}

export interface AdminInitialState {
  dbConfigured: boolean;
  isAuthenticated: boolean;
  isAuthorizedAdmin: boolean;
  fullName: string | null;
  email: string | null;
  counts: AdminInitialCounts | null;
}

interface AdminShellProps {
  initialState: AdminInitialState;
}

type AdminNavSection =
  | 'overview'
  | 'riders'
  | 'geography'
  | 'fares'
  | 'governance';

const NAV_ITEMS: {
  id: AdminNavSection;
  label: string;
  Icon: typeof LayoutDashboard;
}[] = [
  { id: 'overview', label: 'Overview', Icon: LayoutDashboard },
  { id: 'riders', label: 'Invitations & Riders', Icon: UserPlus },
  { id: 'geography', label: 'Zones & Landmarks', Icon: MapPinned },
  { id: 'fares', label: 'Fare Guidance', Icon: Compass },
  { id: 'governance', label: 'Audit & Config', Icon: Settings },
];

export function AdminShell({ initialState }: AdminShellProps) {
  const router = useRouter();
  const [section, setSection] = useState<AdminNavSection>('overview');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleAdminSignIn(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ZOGBEM',
        },
        body: JSON.stringify({
          email,
          password,
          portal: 'admin',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || 'Administrator verification failed.');
        return;
      }
      router.refresh();
    } catch {
      setErrorMessage('Network error while contacting authentication server.');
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

  // Gate 1: Unauthenticated -> Isolated Admin Sign-In
  if (!initialState.isAuthenticated) {
    return (
      <div className="flex min-h-screen flex-col justify-center bg-canvas px-4 py-12">
        <div className="mx-auto w-full max-w-md space-y-6">
          <div className="flex items-center justify-between">
            <BrandWordmark href="/admin" />
            <span className="text-xs font-medium text-ink-muted">
              Administrator Console
            </span>
          </div>

          <SurfaceCard
            title="Administrator Sign In"
            description="Independent server-verified administrator access required."
          >
            {!initialState.dbConfigured && (
              <div className="mb-4">
                <StatusIndicator
                  tone="warning"
                  label="Supabase not configured"
                  detail="Configure your Supabase project credentials from .env.example to authenticate administrators."
                />
              </div>
            )}

            <form onSubmit={handleAdminSignIn} className="space-y-4">
              <FormField
                id="admin-email"
                label="Administrator email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@zogbem.example"
              />
              <FormField
                id="admin-password"
                label="Password"
                type="password"
                autoComplete="current-password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter administrator password"
              />

              {errorMessage && (
                <StatusIndicator
                  tone="danger"
                  label="Access denied"
                  detail={errorMessage}
                />
              )}

              <Button
                type="submit"
                variant="primary"
                size="lg"
                fullWidth
                disabled={busy}
              >
                {busy ? 'Verifying role...' : 'Sign In as Administrator'}
              </Button>
            </form>
          </SurfaceCard>
        </div>
      </div>
    );
  }

  // Gate 2: Authenticated non-admin -> Explicit 403 Deny Screen
  if (!initialState.isAuthorizedAdmin) {
    return (
      <div className="flex min-h-screen flex-col justify-center bg-canvas px-4 py-12">
        <div className="mx-auto w-full max-w-md space-y-6">
          <BrandWordmark href="/admin" />
          <SurfaceCard
            title="403 — Administrator Authorization Required"
            description="Your account is authenticated but does not hold an active administrator role in PostgreSQL."
          >
            <div className="space-y-5">
              <div className="flex items-start gap-3 text-sm text-status-danger">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <p>
                  Server-side role verification blocked access to privileged records and
                  administrative controls.
                </p>
              </div>
              <Button
                variant="secondary"
                size="lg"
                fullWidth
                onClick={handleSignOut}
                disabled={busy}
              >
                Sign Out
              </Button>
            </div>
          </SurfaceCard>
        </div>
      </div>
    );
  }

  // Gate 3: Verified Active Administrator Console
  const counts = initialState.counts ?? {
    zones: 0,
    landmarks: 0,
    invitations: 0,
    riders: 0,
    directionalRoutePrices: 0,
    directionalZonePrices: 0,
    adminAuditLogs: 0,
  };

  return (
    <div className="min-h-screen bg-canvas lg:flex">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-hairline bg-brand-navy text-white lg:flex">
        <div className="flex h-16 items-center border-b border-white/10 px-6">
          <BrandWordmark href="/admin" inverted />
        </div>
        <nav aria-label="Administrator console" className="flex-1 space-y-1 p-4">
          {NAV_ITEMS.map(({ id, label, Icon }) => {
            const active = section === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSection(id)}
                className={`flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3.5 text-left text-sm font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-white/15 text-white'
                    : 'text-white/75 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
        <div className="border-t border-white/10 p-4 text-xs text-white/75">
          <p className="truncate font-medium text-white">
            {initialState.fullName ?? 'Administrator'}
          </p>
          <p className="mt-0.5 truncate">{initialState.email ?? 'Verified role'}</p>
          <button
            type="button"
            onClick={handleSignOut}
            disabled={busy}
            className="mt-3 min-h-[40px] w-full rounded-lg border border-white/20 px-3 text-xs font-medium text-white transition-colors hover:bg-white/10"
          >
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-hairline bg-surface">
          <div className="flex h-16 items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
            <div className="flex items-center gap-3">
              <div className="lg:hidden">
                <BrandWordmark href="/admin" />
              </div>
              <p className="hidden text-sm font-medium text-ink-muted lg:block">
                Admin Console /{' '}
                <span className="font-semibold text-ink">
                  {NAV_ITEMS.find((n) => n.id === section)?.label}
                </span>
              </p>
            </div>
            <div className="flex items-center gap-3">
              <StatusIndicator tone="success" label="Admin verified" />
              <div className="lg:hidden">
                <Button variant="secondary" onClick={handleSignOut} disabled={busy}>
                  Sign Out
                </Button>
              </div>
            </div>
          </div>

          {/* Mobile section switcher */}
          <div className="flex gap-1 overflow-x-auto border-t border-hairline px-4 py-2 lg:hidden">
            {NAV_ITEMS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => setSection(id)}
                className={`min-h-[40px] rounded-lg px-3 text-xs font-medium whitespace-nowrap shrink-0 ${
                  section === id
                    ? 'bg-brand-navy text-white'
                    : 'bg-canvas text-ink-muted'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 p-4 sm:p-6 lg:p-8">
          {section === 'overview' && (
            <>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                {[
                  { label: 'Pilot Zones', value: counts.zones },
                  { label: 'Verified Landmarks', value: counts.landmarks },
                  { label: 'Rider Invitations', value: counts.invitations },
                  { label: 'Riders', value: counts.riders },
                ].map((metric) => (
                  <div
                    key={metric.label}
                    className="rounded-xl border border-hairline bg-surface p-4"
                  >
                    <p className="text-xs font-medium text-ink-muted">{metric.label}</p>
                    <p className="mt-2 text-2xl font-bold text-brand-navy tabular-nums">
                      {metric.value}
                    </p>
                  </div>
                ))}
              </div>

              <SurfaceCard
                title={`${BRAND_CONFIG.pilotArea.city} Pilot Operations Readiness`}
                description="Live database record counts verified under administrator Row Level Security."
              >
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="rounded-lg border border-hairline bg-canvas/50 p-4">
                    <p className="text-xs text-ink-muted">Directional Route Prices</p>
                    <p className="mt-1 text-xl font-bold text-ink tabular-nums">
                      {counts.directionalRoutePrices}
                    </p>
                  </div>
                  <div className="rounded-lg border border-hairline bg-canvas/50 p-4">
                    <p className="text-xs text-ink-muted">Directional Zone Prices</p>
                    <p className="mt-1 text-xl font-bold text-ink tabular-nums">
                      {counts.directionalZonePrices}
                    </p>
                  </div>
                  <div className="rounded-lg border border-hairline bg-canvas/50 p-4">
                    <p className="text-xs text-ink-muted">Audit Log Entries</p>
                    <p className="mt-1 text-xl font-bold text-ink tabular-nums">
                      {counts.adminAuditLogs}
                    </p>
                  </div>
                </div>
              </SurfaceCard>
            </>
          )}

          {section === 'riders' && (
            <SurfaceCard
              title="Rider Invitations & Approvals"
              description="Manage administrator-issued single-use rider invitations and approval decisions."
            >
              <EmptyState
                title="No rider records provisioned yet"
                description="Stage 1 establishes the invitation schema, rider approval constraints, and RLS rules with zero fabricated riders."
              />
            </SurfaceCard>
          )}

          {section === 'geography' && (
            <div className="space-y-6">
              <SurfaceCard
                title="Zones & Verified Landmarks"
                description="All pilot landmarks must be explicitly verified by an administrator with real coordinates."
              >
                <EmptyState
                  title="No zones or verified landmarks created yet"
                  description="Zero placeholder landmarks or fake coordinates are seeded in Stage 1."
                />
              </SurfaceCard>
              <SurfaceCard title="Pilot Area Reference Map">
                <PilotMapShell heightClass="h-80" />
              </SurfaceCard>
            </div>
          )}

          {section === 'fares' && (
            <SurfaceCard
              title="Directional Route & Zone Fare Guidance"
              description="Origin-to-destination directional pricing tables (A → B is stored independently from B → A)."
            >
              <EmptyState
                title="No directional fares configured yet"
                description="Minimum, recommended, and maximum NGN guidance ranges are validated by database CHECK constraints."
              />
            </SurfaceCard>
          )}

          {section === 'governance' && (
            <SurfaceCard
              title="Admin Audit Logs & Application Configuration"
              description="Audit logs are strictly append-only at the PostgreSQL RLS layer."
            >
              <div className="space-y-4">
                <div className="flex items-start gap-3 rounded-lg border border-hairline bg-canvas/50 p-4 text-sm">
                  <ClipboardList
                    className="mt-0.5 h-4 w-4 shrink-0 text-brand-navy"
                    aria-hidden="true"
                  />
                  <p className="text-ink-muted">
                    Every privileged administrative action is designed to record before/after
                    JSON snapshots in <code className="font-mono text-ink">admin_audit_logs</code>,
                    where UPDATE and DELETE are prohibited for all roles.
                  </p>
                </div>
                <EmptyState
                  title="No audit log entries recorded yet"
                  description="Privileged mutations performed in later stages will populate this immutable trail."
                />
              </div>
            </SurfaceCard>
          )}
        </main>
      </div>
    </div>
  );
}
