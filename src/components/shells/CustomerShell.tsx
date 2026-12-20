'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Compass, MapPin, ShieldCheck, UserCheck } from 'lucide-react';
import { BRAND_CONFIG } from '@/config/brand';
import { BrandWordmark } from '@/components/ui/BrandWordmark';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { StatusIndicator } from '@/components/ui/StatusIndicator';
import { SurfaceCard } from '@/components/ui/SurfaceCard';
import { PilotMapShell } from '@/components/map/PilotMapShell';

export interface CustomerInitialSession {
  dbConfigured: boolean;
  authenticated: boolean;
  userId: string | null;
  customerId: string | null;
  isAnonymous: boolean;
  displayName: string | null;
  contactPhone: string | null;
  phoneVerified: boolean;
}

interface CustomerShellProps {
  initialSession: CustomerInitialSession;
}

type CustomerSection = 'request' | 'landmarks' | 'session';

export function CustomerShell({ initialSession }: CustomerShellProps) {
  const [session, setSession] = useState<CustomerInitialSession>(initialSession);
  const [displayName, setDisplayName] = useState(initialSession.displayName ?? '');
  const [contactPhone, setContactPhone] = useState(initialSession.contactPhone ?? '');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'warning' | 'danger';
    message: string;
  } | null>(null);
  const [activeTab, setActiveTab] = useState<CustomerSection>('request');

  async function handleStartOrUpdateSession() {
    setBusy(true);
    setFeedback(null);
    try {
      const payload: { displayName?: string; contactPhone?: string } = {};
      if (displayName.trim()) {
        payload.displayName = displayName.trim();
      }
      if (contactPhone.trim()) {
        payload.contactPhone = contactPhone.trim();
      }

      const response = await fetch('/api/customer/session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ZOGBEM',
        },
        body: JSON.stringify(payload),
      });
      const data = await response.json();

      if (!response.ok) {
        const isWarning =
          response.status === 503 ||
          response.status === 429 ||
          data.code === 'captcha_required';
        setFeedback({
          tone: isWarning ? 'warning' : 'danger',
          message: data.error || 'Could not initialize guest session.',
        });
        return;
      }

      const nextSession: CustomerInitialSession = {
        dbConfigured: true,
        authenticated: true,
        userId: data.session?.userId ?? null,
        customerId: data.session?.customerId ?? null,
        isAnonymous: Boolean(data.session?.isAnonymous),
        displayName: data.session?.displayName ?? null,
        contactPhone: data.session?.contactPhone ?? null,
        phoneVerified: Boolean(data.session?.phoneVerified),
      };
      setSession(nextSession);
      if (nextSession.displayName !== null) {
        setDisplayName(nextSession.displayName);
      }
      if (nextSession.contactPhone !== null) {
        setContactPhone(nextSession.contactPhone);
      }
      setFeedback({
        tone: 'success',
        message: data.reused
          ? 'Existing anonymous customer session reused and synced.'
          : 'Anonymous customer session created and linked to your private customer profile.',
      });
    } catch {
      setFeedback({
        tone: 'danger',
        message: 'Network error while contacting customer session service.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleEndSession() {
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch('/api/customer/session', {
        method: 'DELETE',
        headers: { 'X-Requested-With': 'ZOGBEM' },
      });
      if (!response.ok) {
        setFeedback({
          tone: 'danger',
          message: 'Could not end the active guest session.',
        });
        return;
      }
      setSession((prev) => ({
        ...prev,
        authenticated: false,
        userId: null,
        customerId: null,
        isAnonymous: false,
        displayName: null,
        contactPhone: null,
        phoneVerified: false,
      }));
      setDisplayName('');
      setContactPhone('');
      setFeedback({
        tone: 'warning',
        message: 'Anonymous guest session signed out from this browser.',
      });
    } catch {
      setFeedback({
        tone: 'danger',
        message: 'Failed to sign out of guest session.',
      });
    } finally {
      setBusy(false);
    }
  }

  function jumpToSection(section: CustomerSection) {
    setActiveTab(section);
    const el = document.getElementById(`customer-${section}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  return (
    <div className="min-h-screen bg-canvas pb-20 sm:pb-12">
      {/* Top Bar: 3-zone contract; never links to /admin */}
      <header className="sticky top-0 z-30 border-b border-hairline bg-surface/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-8 px-4 sm:h-16 sm:px-6 lg:px-8">
          <BrandWordmark href="/" />

          <nav
            aria-label="Customer navigation"
            className="hidden items-center gap-6 text-sm font-medium text-ink-muted md:flex"
          >
            <button
              type="button"
              onClick={() => jumpToSection('request')}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-brand-navy"
            >
              Ride Shell
            </button>
            <button
              type="button"
              onClick={() => jumpToSection('landmarks')}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-brand-navy"
            >
              Landmarks
            </button>
            <button
              type="button"
              onClick={() => jumpToSection('session')}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-brand-navy"
            >
              Guest Session
            </button>
            <Link
              href="/rider"
              className="whitespace-nowrap shrink-0 transition-colors hover:text-brand-navy"
            >
              Rider Portal
            </Link>
          </nav>

          <div className="shrink-0">
            {session.authenticated ? (
              <Button
                variant="secondary"
                onClick={handleEndSession}
                disabled={busy}
              >
                End Session
              </Button>
            ) : (
              <Button
                variant="accent"
                onClick={handleStartOrUpdateSession}
                disabled={busy}
              >
                {busy ? 'Starting...' : 'Start Guest Session'}
              </Button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        {/* Hero Band */}
        <section className="mb-8 rounded-xl bg-brand-navy px-6 py-8 text-white sm:px-8 sm:py-10">
          <div className="max-w-3xl">
            <p className="text-xs font-medium text-brand-amber">
              {BRAND_CONFIG.pilotArea.city} Pilot · {BRAND_CONFIG.pilotArea.serviceMode} · Direct Fare Agreement
            </p>
            <h1 className="mt-2.5 text-2xl font-bold tracking-tight text-balance sm:text-4xl">
              Request an okada across verified {BRAND_CONFIG.pilotArea.city} landmarks.
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/80 sm:text-base">
              Propose your fare with transparent route and zone guidance, negotiate directly with
              approved riders, and start your trip only after both parties agree.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-white/75">
              <span>Okada only</span>
              <span aria-hidden="true">·</span>
              <span>No online payments or wallets</span>
              <span aria-hidden="true">·</span>
              <span>Private anonymous customer identity</span>
            </div>
          </div>
        </section>

        {/* Responsive 2-Column Workspace */}
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          {/* Primary Column */}
          <div className="space-y-6 lg:col-span-7">
            <SurfaceCard
              id="customer-request"
              title="Ride Request Workspace"
              description="Phase 1 establishes anonymous customer authentication, verified landmark architecture, and fare-guidance storage. Live matching and fare negotiation arrive in Stage 2."
            >
              <div className="space-y-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="rounded-lg border border-hairline bg-canvas/50 p-4">
                    <p className="text-xs font-medium text-ink-muted">Transport Mode</p>
                    <p className="mt-1 text-base font-semibold text-ink">Okada only</p>
                    <p className="mt-1 text-xs text-ink-muted">
                      Enforced at both application and database schema levels.
                    </p>
                  </div>
                  <div className="rounded-lg border border-hairline bg-canvas/50 p-4">
                    <p className="text-xs font-medium text-ink-muted">Trip Start Rule</p>
                    <p className="mt-1 text-base font-semibold text-ink">
                      Mutual agreement required
                    </p>
                    <p className="mt-1 text-xs text-ink-muted">
                      Trips cannot begin until customer and rider both confirm the fare.
                    </p>
                  </div>
                </div>

                <EmptyState
                  title="Ride matching and negotiation begin in Stage 2"
                  description="Stage 1 does not dispatch requests or run fare offers yet. Once an administrator verifies Ilorin pilot landmarks and fares, Stage 2 will unlock live requests here."
                />
              </div>
            </SurfaceCard>

            <SurfaceCard
              id="customer-landmarks"
              title="Verified Landmarks & Fare Guidance"
              description="Directional route and zone fare guidance for the Ilorin pilot area."
            >
              <EmptyState
                title="No verified landmarks or fares published yet"
                description="By design, no fabricated landmarks, coordinates, or fare estimates are pre-populated. Verified records will appear automatically once created by an administrator."
              />
            </SurfaceCard>
          </div>

          {/* Secondary Column: Guest Session & Leaflet Map */}
          <div className="space-y-6 lg:col-span-5">
            <SurfaceCard
              id="customer-session"
              title="Customer Guest Session"
              description="Anonymous authentication isolating your ride requests and live updates under Row Level Security without requiring an email or password."
            >
              <div className="space-y-4">
                {!session.dbConfigured ? (
                  <StatusIndicator
                    tone="warning"
                    label="Authentication service unavailable"
                    detail="Connect the application to Supabase with Anonymous Sign-Ins enabled to activate guest customer sessions."
                  />
                ) : session.authenticated ? (
                  <div className="space-y-2">
                    <StatusIndicator
                      tone="success"
                      label="Active anonymous guest session"
                      detail="Authenticated via Supabase Auth and scoped strictly to your private customer record."
                    />
                    <dl className="mt-3 grid grid-cols-1 gap-2 border-t border-hairline pt-3 text-xs">
                      <div className="flex items-center justify-between gap-4">
                        <dt className="text-ink-muted">Customer ID</dt>
                        <dd className="font-mono text-ink tabular-nums">
                          {session.customerId ? `${session.customerId.slice(0, 8)}…` : '—'}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <dt className="text-ink-muted">Auth Identity</dt>
                        <dd className="font-mono text-ink tabular-nums">
                          {session.userId ? `${session.userId.slice(0, 8)}…` : '—'}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <dt className="text-ink-muted">Phone Status</dt>
                        <dd className="text-ink">
                          {session.contactPhone
                            ? session.phoneVerified
                              ? 'Verified'
                              : 'Unverified contact number'
                            : 'Not supplied yet'}
                        </dd>
                      </div>
                    </dl>
                  </div>
                ) : (
                  <StatusIndicator
                    tone="neutral"
                    label="No active guest session"
                    detail="Start as a guest now, or supply your name and phone number when making your first ride request."
                  />
                )}

                <div className="space-y-3 pt-1">
                  <FormField
                    id="guest-display-name"
                    label="Name for riders (optional until first request)"
                    placeholder="e.g. Amina"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    helperText="Stored only under your private customer profile."
                    maxLength={80}
                  />
                  <FormField
                    id="guest-contact-phone"
                    label="Contact phone (optional, unverified)"
                    type="tel"
                    placeholder="e.g. 0803 000 0000"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    helperText="Used only so matched riders can coordinate pickup. Not treated as a verified phone login."
                    maxLength={25}
                  />
                  <Button
                    variant="primary"
                    size="lg"
                    fullWidth
                    onClick={handleStartOrUpdateSession}
                    disabled={busy}
                  >
                    {busy
                      ? session.authenticated
                        ? 'Saving guest details...'
                        : 'Starting guest session...'
                      : session.authenticated
                        ? 'Save Guest Contact Details'
                        : 'Start Anonymous Guest Session'}
                  </Button>
                </div>

                {feedback && (
                  <div className="border-t border-hairline pt-3">
                    <StatusIndicator
                      tone={feedback.tone}
                      label={
                        feedback.tone === 'success'
                          ? 'Updated'
                          : feedback.tone === 'warning'
                            ? 'Notice'
                            : 'Error'
                      }
                      detail={feedback.message}
                    />
                  </div>
                )}
              </div>
            </SurfaceCard>

            <SurfaceCard
              title={`${BRAND_CONFIG.pilotArea.city} Pilot Map Viewport`}
              description="Leaflet map foundation ready for admin-verified pilot landmarks."
            >
              <PilotMapShell
                caption="Showing general Ilorin city viewport only. No unverified landmark pins or coordinates are plotted."
              />
            </SurfaceCard>
          </div>
        </div>
      </main>

      {/* Mobile Bottom Tab Bar (60px height; strictly <= 15% mobile viewport sticky cap) */}
      <nav
        aria-label="Mobile customer navigation"
        className="fixed right-0 bottom-0 left-0 z-40 border-t border-hairline bg-surface/95 backdrop-blur-md md:hidden"
      >
        <div className="grid h-15 grid-cols-4 items-center">
          <button
            type="button"
            onClick={() => jumpToSection('request')}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
              activeTab === 'request' ? 'text-brand-navy' : 'text-ink-muted'
            }`}
          >
            <Compass className="h-5 w-5" aria-hidden="true" />
            <span>Ride</span>
          </button>
          <button
            type="button"
            onClick={() => jumpToSection('landmarks')}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
              activeTab === 'landmarks' ? 'text-brand-navy' : 'text-ink-muted'
            }`}
          >
            <MapPin className="h-5 w-5" aria-hidden="true" />
            <span>Landmarks</span>
          </button>
          <button
            type="button"
            onClick={() => jumpToSection('session')}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
              activeTab === 'session' ? 'text-brand-navy' : 'text-ink-muted'
            }`}
          >
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            <span>Session</span>
          </button>
          <Link
            href="/rider"
            className="flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-ink-muted"
          >
            <UserCheck className="h-5 w-5" aria-hidden="true" />
            <span>Rider</span>
          </Link>
        </div>
      </nav>
    </div>
  );
}
