'use client';

import { useState, type FormEvent } from 'react';
import { ArrowRight, Bike, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { BRAND_CONFIG } from '@/config/brand';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { NoticeBanner } from '@/components/ui/NoticeBanner';
import { StatusIndicator } from '@/components/ui/StatusIndicator';
import { SurfaceCard } from '@/components/ui/SurfaceCard';
import type { RiderAuthScreen } from '@/components/rider/types';

interface RiderAuthScreensProps {
  screen: RiderAuthScreen;
  onSwitchScreen: (screen: RiderAuthScreen) => void;
  dbConfigured: boolean;
  busy: boolean;
  feedback: { tone: 'success' | 'warning' | 'danger'; message: string } | null;
  onSignIn: (email: string, password: string) => Promise<void>;
}

/**
 * R04 (Rider Sign In) & Corrected R02 (Public Rider Registration without invitation code).
 * Preserves existing /api/auth/login (portal: 'rider') and honestly discloses that public
 * rider registration awaits Migration 0011 without simulating a DB write or calling the
 * legacy invitation-gated endpoint.
 */
export function RiderAuthScreens({
  screen,
  onSwitchScreen,
  dbConfigured,
  busy,
  feedback,
  onSignIn,
}: RiderAuthScreensProps) {
  // R04 Sign-In state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // R02 Open Public Registration state (no invitation code)
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [plateNumber, setPlateNumber] = useState('');
  const [bikeModel, setBikeModel] = useState('');
  const [bikeColor, setBikeColor] = useState('');
  const [confirmPilotArea, setConfirmPilotArea] = useState(false);
  const [confirmSafetyRules, setConfirmSafetyRules] = useState(false);
  const [applicationError, setApplicationError] = useState<string | null>(null);
  const [backendPendingNotice, setBackendPendingNotice] = useState(false);

  async function handleLoginSubmit(e: FormEvent) {
    e.preventDefault();
    await onSignIn(loginEmail, loginPassword);
  }

  function handleApplicationSubmit(e: FormEvent) {
    e.preventDefault();
    setApplicationError(null);

    if (!fullName.trim() || !phone.trim() || !email.trim() || password.length < 8) {
      setApplicationError(
        'Complete your full name, phone number, email address, and a password of at least 8 characters.'
      );
      return;
    }
    if (!confirmPilotArea || !confirmSafetyRules) {
      setApplicationError(
        'Confirm your Ilorin operating eligibility and okada safety requirements before submitting.'
      );
      return;
    }

    // Mandatory safeguard: do not fabricate a successful application or call legacy invitation endpoint.
    setBackendPendingNotice(true);
  }

  // R04 — Dedicated Rider Sign In
  if (screen === 'R04') {
    return (
      <div className="mx-auto max-w-5xl">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-stretch">
          <section className="flex flex-col justify-between rounded-2xl bg-brand-navy p-6 text-white sm:p-8 lg:col-span-5">
            <div>
              <p className="text-[11px] font-semibold tracking-wider text-brand-amber uppercase">
                {BRAND_CONFIG.pilotArea.city} Rider Portal · Okada Only
              </p>
              <h1 className="mt-2.5 text-2xl font-bold tracking-tight text-balance sm:text-3xl">
                Sign in to your ZOGBEM rider account.
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-white/80">
                Approved okada riders manage availability, respond to customer fare proposals, and complete confirmed journeys from this portal.
              </p>
            </div>

            <div className="mt-6 space-y-3 border-t border-white/15 pt-5 text-xs text-white/80">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-amber" aria-hidden="true" />
                <span>Only verified and administrator-approved riders receive ride requests.</span>
              </div>
              <div className="flex items-start gap-2.5">
                <Bike className="mt-0.5 h-4 w-4 shrink-0 text-brand-amber" aria-hidden="true" />
                <span>Offline cash settlement only · One counteroffer maximum.</span>
              </div>
            </div>
          </section>

          <div className="lg:col-span-7">
            <SurfaceCard
              kicker="Rider Sign In"
              title="Welcome back"
              description="Enter the email address and password for your registered ZOGBEM rider account."
              className="h-full"
            >
              {!dbConfigured && (
                <div className="mb-4">
                  <StatusIndicator
                    tone="warning"
                    label="Supabase Auth not configured"
                    detail="Configure Supabase connection variables in your environment to sign in."
                  />
                </div>
              )}

              <form onSubmit={handleLoginSubmit} className="space-y-4">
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
                  type={showLoginPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  minLength={8}
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Enter your password"
                  rightSlot={
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword((prev) => !prev)}
                      aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                      className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-ink-muted hover:bg-canvas hover:text-ink"
                    >
                      {showLoginPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  }
                />

                {feedback && (
                  <StatusIndicator
                    tone={feedback.tone}
                    label={
                      feedback.tone === 'success'
                        ? 'Signed in'
                        : feedback.tone === 'warning'
                          ? 'Service Notice'
                          : 'Sign-in blocked'
                    }
                    detail={feedback.message}
                  />
                )}

                <Button
                  type="submit"
                  variant="accent"
                  size="lg"
                  fullWidth
                  disabled={busy}
                >
                  <span>{busy ? 'Verifying credentials...' : 'Sign in to rider portal'}</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </form>

              <div className="mt-6 border-t border-hairline pt-4 text-center text-sm text-ink-muted">
                <span>New to ZOGBEM in {BRAND_CONFIG.pilotArea.city}? </span>
                <button
                  type="button"
                  onClick={() => onSwitchScreen('R02')}
                  className="font-semibold text-brand-navy underline-offset-4 hover:underline"
                >
                  Apply to ride with ZOGBEM
                </button>
              </div>
            </SurfaceCard>
          </div>
        </div>
      </div>
    );
  }

  // R02 — Corrected Public Rider Registration (NO invitation code)
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <section className="rounded-2xl bg-brand-navy p-5 text-white sm:p-6">
        <p className="text-[11px] font-semibold tracking-wider text-brand-amber uppercase">
          Open Rider Application · {BRAND_CONFIG.pilotArea.city} Pilot
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-balance sm:text-3xl">
          Apply to ride with ZOGBEM.
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-white/80">
          Public rider registration is open without an invitation code. Submitting an application starts contact, identity, and okada eligibility verification—operational access requires administrator approval.
        </p>
      </section>

      <SurfaceCard
        kicker="Public Application"
        title="Contact, identity & okada details"
        description="Complete all required fields accurately for administrator verification."
      >
        <form onSubmit={handleApplicationSubmit} className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField
              id="reg-full-name"
              label="Full legal name"
              required
              value={fullName}
              onChange={(e) => {
                setFullName(e.target.value);
                setBackendPendingNotice(false);
              }}
              placeholder="e.g. Tunde Adebayo"
            />
            <FormField
              id="reg-phone"
              label="Active phone number"
              type="tel"
              required
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                setBackendPendingNotice(false);
              }}
              placeholder="e.g. +234 803 000 0000"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField
              id="reg-email"
              label="Email address"
              type="email"
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setBackendPendingNotice(false);
              }}
              placeholder="rider@example.com"
              helperText="Used for verification and rider portal sign-in."
            />
            <FormField
              id="reg-password"
              label="Create password"
              type={showRegPassword ? 'text' : 'password'}
              required
              minLength={8}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setBackendPendingNotice(false);
              }}
              placeholder="Minimum 8 characters"
              rightSlot={
                <button
                  type="button"
                  onClick={() => setShowRegPassword((prev) => !prev)}
                  aria-label={showRegPassword ? 'Hide password' : 'Show password'}
                  className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-ink-muted hover:bg-canvas hover:text-ink"
                >
                  {showRegPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              }
            />
          </div>

          <div className="border-t border-hairline pt-4">
            <p className="mb-3 text-xs font-semibold tracking-wider text-ink-muted uppercase">
              Okada Motorcycle Details
            </p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <FormField
                id="reg-plate"
                label="Plate number"
                value={plateNumber}
                onChange={(e) => setPlateNumber(e.target.value)}
                placeholder="e.g. KW-000-AA"
              />
              <FormField
                id="reg-bike-model"
                label="Motorcycle model"
                value={bikeModel}
                onChange={(e) => setBikeModel(e.target.value)}
                placeholder="e.g. Bajaj Boxer 125"
              />
              <FormField
                id="reg-bike-color"
                label="Bike colour"
                value={bikeColor}
                onChange={(e) => setBikeColor(e.target.value)}
                placeholder="e.g. Red / Dark blue"
              />
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-hairline bg-canvas/50 p-4">
            <label className="flex min-h-[44px] cursor-pointer items-start gap-3 text-sm text-ink">
              <input
                type="checkbox"
                checked={confirmPilotArea}
                onChange={(e) => setConfirmPilotArea(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-hairline accent-brand-navy"
              />
              <span>
                I operate an okada motorcycle within the {BRAND_CONFIG.pilotArea.city} pilot service area and agree to ZOGBEM&apos;s mutual fare agreement rules.
              </span>
            </label>
            <label className="flex min-h-[44px] cursor-pointer items-start gap-3 text-sm text-ink">
              <input
                type="checkbox"
                checked={confirmSafetyRules}
                onChange={(e) => setConfirmSafetyRules(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-hairline accent-brand-navy"
              />
              <span>
                I understand registration does not grant immediate access and that identity, contact, and helmet/operating eligibility must be verified by an administrator.
              </span>
            </label>
          </div>

          <NoticeBanner tone="info" title="Verification & administrator approval required">
            Approved riders only: applicants remain in pending review with zero access to Free/Busy mode or customer requests until verified and approved by an active administrator.
          </NoticeBanner>

          {applicationError && (
            <NoticeBanner tone="danger" title="Missing details">
              {applicationError}
            </NoticeBanner>
          )}

          {backendPendingNotice && (
            <NoticeBanner tone="warning" title="Public rider registration backend pending (Migration 0011)">
              Open public rider submission requires Migration 0011 and the hardened open-registration backend endpoint, which have not been deployed yet. No application record was created. Existing invited accounts can sign in via Rider Sign In.
            </NoticeBanner>
          )}

          <div className="flex flex-col-reverse gap-3 border-t border-hairline pt-4 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              onClick={() => onSwitchScreen('R04')}
              className="min-h-[44px] text-sm font-semibold text-brand-navy underline-offset-4 hover:underline"
            >
              Already registered? Sign in
            </button>
            <Button type="submit" variant="accent" size="lg">
              <span>Submit application</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </form>
      </SurfaceCard>
    </div>
  );
}
