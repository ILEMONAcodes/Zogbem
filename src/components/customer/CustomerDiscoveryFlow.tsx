'use client';

import { useState } from 'react';
import {
  ArrowRight,
  Clock,
  Compass,
  MapPin,
  Navigation,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { BRAND_CONFIG } from '@/config/brand';
import { PilotMapShell } from '@/components/map/PilotMapShell';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { FareInput } from '@/components/ui/FareInput';
import { FormField } from '@/components/ui/FormField';
import { NoticeBanner } from '@/components/ui/NoticeBanner';
import { StatusTag } from '@/components/ui/StatusTag';
import { StepProgressHeader } from '@/components/ui/StepProgressHeader';
import { SurfaceCard } from '@/components/ui/SurfaceCard';
import {
  formatNaira,
  type CustomerDestinationOption,
  type CustomerDiscoveryStep,
  type CustomerRideDraft,
} from '@/components/customer/types';

interface CustomerDiscoveryFlowProps {
  step: CustomerDiscoveryStep;
  onStepChange: (step: CustomerDiscoveryStep) => void;
  draft: CustomerRideDraft;
  onDraftChange: (updater: (prev: CustomerRideDraft) => CustomerRideDraft) => void;
  dbConfigured: boolean;
  sessionAuthenticated: boolean;
  verifiedDestinations: CustomerDestinationOption[];
  onStartSessionPrompt: () => void;
  onCancelPendingRequest?: () => void;
}

export function CustomerDiscoveryFlow({
  step,
  onStepChange,
  draft,
  onDraftChange,
  dbConfigured,
  sessionAuthenticated,
  verifiedDestinations,
  onStartSessionPrompt,
  onCancelPendingRequest,
}: CustomerDiscoveryFlowProps) {
  const [destinationSearch, setDestinationSearch] = useState('');
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [fareError, setFareError] = useState<string | null>(null);
  const [submissionNotice, setSubmissionNotice] = useState<string | null>(null);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);

  const pickupDisplay =
    draft.pickupNote.trim() ||
    (draft.pickupCoords
      ? `Pin set (${draft.pickupCoords[0].toFixed(4)}, ${draft.pickupCoords[1].toFixed(4)})`
      : '');

  const filteredDestinations = verifiedDestinations.filter((d) => {
    const q = destinationSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      d.name.toLowerCase().includes(q) ||
      d.zoneName.toLowerCase().includes(q) ||
      (d.addressNote ?? '').toLowerCase().includes(q)
    );
  });

  function handleConfirmPickup() {
    if (!draft.pickupCoords && !draft.pickupNote.trim()) {
      setGpsError(
        'Place a pin on the Ilorin map or enter a clear pickup description to continue.'
      );
      return;
    }
    setGpsError(null);
    onDraftChange((prev) => ({ ...prev, pickupConfirmed: true }));
    onStepChange('C03');
  }

  function handleValidateAndSubmitProposal() {
    const parsed = Number.parseInt(draft.proposedFareNgn, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setFareError('Enter a whole fare amount above ₦0 in Nigerian Naira.');
      return;
    }
    setFareError(null);
    // Honest backend boundary: Stage 2 ride-request creation API is not implemented yet.
    setSubmissionNotice(
      'Ride request submission requires the Stage 2 server-validated ride-request API and verified Ilorin landmarks. No request was created in the database.'
    );
  }

  // C01 — Home / Discovery (Full-bleed mobile map + bottom sheet; 60/40 split on desktop)
  if (step === 'C01') {
    return (
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-start md:gap-6">
        {/* Map Region */}
        <div className="md:col-span-7">
          <div className="relative overflow-hidden rounded-2xl border border-hairline bg-surface p-2 sm:p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2">
                <Compass className="h-4 w-4 text-brand-navy" aria-hidden="true" />
                <span className="text-xs font-semibold text-brand-navy">
                  {BRAND_CONFIG.pilotArea.city} Okada Pilot Area
                </span>
              </div>
              <StatusTag tone={dbConfigured ? 'success' : 'warning'}>
                {dbConfigured ? 'Service active' : 'Setup required'}
              </StatusTag>
            </div>
            <PilotMapShell
              heightClass="h-[300px] sm:h-[380px] lg:h-[520px]"
              interactivePickup
              pinPosition={draft.pickupCoords}
              onPinChange={(coords) => {
                setGpsError(null);
                onDraftChange((prev) => ({ ...prev, pickupCoords: coords }));
              }}
              showLocateControl
              onLocateError={setGpsError}
              caption="General Ilorin viewport. Only administrator-verified landmarks are plotted once configured."
            />
          </div>
        </div>

        {/* Bottom Sheet / Side Panel */}
        <div className="-mt-6 relative z-10 md:col-span-5 md:mt-0">
          <BottomSheet
            footer={
              <Button
                variant="primary"
                size="lg"
                fullWidth
                onClick={() => onStepChange('C02')}
              >
                <span>Continue to Pickup &amp; Fare Guidance</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            }
          >
            <div className="space-y-4">
              <div>
                <p className="text-[11px] font-semibold tracking-wider text-brand-amber uppercase">
                  Okada Only · Offline Cash Settlement
                </p>
                <h1 className="mt-1 text-xl font-bold tracking-tight text-ink text-balance sm:text-2xl">
                  Where are you heading?
                </h1>
                <p className="mt-1 text-sm text-ink-muted">
                  Set your pickup in Ilorin, choose a verified destination, and propose your fare.
                </p>
              </div>

              {/* Interactive Location Selector Rows */}
              <div className="divide-y divide-hairline overflow-hidden rounded-xl border border-hairline bg-canvas/40">
                <button
                  type="button"
                  onClick={() => onStepChange('C02')}
                  className="flex min-h-[56px] w-full items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-amber"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-navy text-white">
                    <Navigation className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold tracking-wide text-ink-muted uppercase">
                      Pickup location
                    </p>
                    <p className="truncate text-sm font-medium text-ink">
                      {pickupDisplay || 'Pin on map or describe pickup'}
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => onStepChange('C03')}
                  className="flex min-h-[56px] w-full items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-amber"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-amber text-brand-navy">
                    <MapPin className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold tracking-wide text-ink-muted uppercase">
                      Destination
                    </p>
                    <p className="truncate text-sm font-medium text-ink">
                      {draft.destination
                        ? `${draft.destination.name} · ${draft.destination.zoneName}`
                        : 'Select verified destination'}
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
                </button>
              </div>

              {/* Quick Action Buttons */}
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => onStepChange('C02')}>
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Pin on map</span>
                </Button>
                <Button variant="secondary" size="sm" onClick={() => onStepChange('C03')}>
                  <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Supported destinations</span>
                </Button>
              </div>

              {!sessionAuthenticated && (
                <NoticeBanner
                  tone="info"
                  title="Anonymous guest session ready"
                  action={
                    <Button variant="secondary" size="sm" onClick={onStartSessionPrompt}>
                      Manage
                    </Button>
                  }
                >
                  You can browse as a guest or activate your private anonymous session in Profile before requesting.
                </NoticeBanner>
              )}

              {gpsError && (
                <NoticeBanner tone="warning" title="Location unavailable">
                  {gpsError}
                </NoticeBanner>
              )}
            </div>
          </BottomSheet>
        </div>
      </div>
    );
  }

  // C02 (Refined C02-alt) — Set Your Pickup (Step 01 / 05)
  if (step === 'C02') {
    return (
      <div className="mx-auto max-w-5xl space-y-5">
        <StepProgressHeader
          step={1}
          totalSteps={5}
          title="Set your pickup point"
          subtitle="Tap or drag the pin within the Ilorin pilot area, or add a clear landmark description."
          onBack={() => onStepChange('C01')}
          backLabel="Back to home"
          rightSlot={
            <StatusTag tone={dbConfigured ? 'success' : 'warning'}>
              {dbConfigured ? 'Service active' : 'Setup required'}
            </StatusTag>
          }
        />

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
          <div className="lg:col-span-7">
            <SurfaceCard padded={false} className="overflow-hidden p-3">
              <PilotMapShell
                heightClass="h-[280px] sm:h-[360px] lg:h-[440px]"
                interactivePickup
                pinPosition={draft.pickupCoords}
                onPinChange={(coords) => {
                  setGpsError(null);
                  onDraftChange((prev) => ({ ...prev, pickupCoords: coords }));
                }}
                pinLabel="Pickup point"
                showLocateControl
                onLocateError={setGpsError}
                caption="Tap anywhere on the map to drop your pickup pin, or drag an existing pin to refine."
              />
            </SurfaceCard>
          </div>

          <div className="space-y-4 lg:col-span-5">
            <SurfaceCard
              kicker="Pickup Details"
              title="Selected pickup location"
            >
              <div className="space-y-4">
                <div className="rounded-xl border border-hairline bg-canvas/60 p-3.5">
                  <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
                    Map pin coordinates
                  </p>
                  <p className="mt-1 font-mono text-sm font-medium text-ink tabular-nums">
                    {draft.pickupCoords
                      ? `${draft.pickupCoords[0].toFixed(5)}, ${draft.pickupCoords[1].toFixed(5)}`
                      : 'No map pin placed yet'}
                  </p>
                </div>

                <FormField
                  id="customer-pickup-note"
                  label="Or enter a pickup description"
                  value={draft.pickupNote}
                  onChange={(e) =>
                    onDraftChange((prev) => ({ ...prev, pickupNote: e.target.value }))
                  }
                  placeholder="e.g. Opposite the main gate, beside the pharmacy"
                  helperText="Helpful when GPS accuracy is limited or you are near a specific entrance."
                  maxLength={160}
                  rightSlot={
                    draft.pickupNote ? (
                      <button
                        type="button"
                        onClick={() =>
                          onDraftChange((prev) => ({ ...prev, pickupNote: '' }))
                        }
                        aria-label="Clear pickup description"
                        className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-ink-muted hover:bg-canvas hover:text-ink"
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    ) : undefined
                  }
                />

                {gpsError && (
                  <NoticeBanner tone="warning" title="Pickup needed">
                    {gpsError}
                  </NoticeBanner>
                )}

                <NoticeBanner tone="success" title="Pickup privacy protection">
                  Your exact pickup point and phone number are shared with a matched rider only after you both agree on a fare.
                </NoticeBanner>

                <Button
                  variant="accent"
                  size="lg"
                  fullWidth
                  onClick={handleConfirmPickup}
                >
                  <span>Confirm pickup point</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </SurfaceCard>
          </div>
        </div>
      </div>
    );
  }

  // C03 — Supported Destination Selection (Step 02 / 05)
  if (step === 'C03') {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <StepProgressHeader
          step={2}
          totalSteps={5}
          title="Select a supported destination"
          subtitle="Choose an administrator-verified landmark within the Ilorin pilot service area."
          onBack={() => onStepChange('C02')}
          backLabel="Back to pickup"
        />

        <SurfaceCard>
          <div className="space-y-4">
            <FormField
              id="destination-search"
              label="Search verified landmarks"
              type="search"
              value={destinationSearch}
              onChange={(e) => setDestinationSearch(e.target.value)}
              placeholder="Search verified Ilorin landmarks or service zones"
              leftSlot={<Search className="h-4 w-4" aria-hidden="true" />}
              rightSlot={
                destinationSearch ? (
                  <button
                    type="button"
                    onClick={() => setDestinationSearch('')}
                    aria-label="Clear search"
                    className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-ink-muted hover:bg-canvas hover:text-ink"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                ) : undefined
              }
            />

            <NoticeBanner tone="warning" title="Pilot coverage boundary">
              Only administrator-verified landmarks in active Ilorin service zones are selectable. Unverified locations cannot be requested.
            </NoticeBanner>

            {filteredDestinations.length === 0 ? (
              <EmptyState
                title={
                  verifiedDestinations.length === 0
                    ? 'No verified pilot destinations published yet'
                    : 'No destinations match your search'
                }
                description={
                  verifiedDestinations.length === 0
                    ? 'ZOGBEM does not pre-populate fabricated landmarks. Once an administrator publishes verified Ilorin landmarks and the Stage 2 catalog endpoint is connected, selectable destinations will appear here.'
                    : 'Try a different landmark or service zone keyword.'
                }
                action={
                  verifiedDestinations.length === 0 ? (
                    <Button variant="secondary" onClick={() => onStepChange('C04')}>
                      Review Fare Guidance step
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <div className="divide-y divide-hairline overflow-hidden rounded-xl border border-hairline">
                {filteredDestinations.map((dest) => {
                  const selected = draft.destination?.id === dest.id;
                  return (
                    <button
                      key={dest.id}
                      type="button"
                      onClick={() =>
                        onDraftChange((prev) => ({ ...prev, destination: dest }))
                      }
                      aria-pressed={selected}
                      className={`flex min-h-[60px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                        selected
                          ? 'bg-brand-navy-soft text-brand-navy'
                          : 'bg-surface hover:bg-canvas/60'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ink">{dest.name}</p>
                        <p className="mt-0.5 text-xs text-ink-muted">
                          {dest.zoneName}
                          {dest.addressNote ? ` · ${dest.addressNote}` : ''}
                        </p>
                      </div>
                      <StatusTag tone={selected ? 'navy' : 'neutral'}>
                        {selected ? 'Selected' : 'Verified'}
                      </StatusTag>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex flex-col-reverse gap-2.5 border-t border-hairline pt-4 sm:flex-row sm:justify-between">
              <Button variant="secondary" onClick={() => onStepChange('C02')}>
                Edit pickup
              </Button>
              <Button
                variant="accent"
                size="lg"
                disabled={!draft.destination}
                onClick={() => onStepChange('C04')}
              >
                <span>Continue to Fare Guidance</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </SurfaceCard>
      </div>
    );
  }

  // C04 — Indicative Fare Guidance (Step 03 / 05)
  if (step === 'C04') {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <StepProgressHeader
          step={3}
          totalSteps={5}
          title="Indicative fare guidance"
          subtitle="Directional NGN guidance helps you propose a fair price. Final fare is always mutually agreed."
          onBack={() => onStepChange('C03')}
          backLabel="Back to destination"
        />

        <SurfaceCard kicker="Your Journey" title="Route summary">
          <dl className="space-y-3 text-sm">
            <div className="flex flex-col gap-1 border-b border-hairline pb-3 sm:flex-row sm:justify-between">
              <dt className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
                Pickup
              </dt>
              <dd className="font-medium text-ink">
                {pickupDisplay || 'Not set yet'}
              </dd>
            </div>
            <div className="flex flex-col gap-1 sm:flex-row sm:justify-between">
              <dt className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
                Destination
              </dt>
              <dd className="font-medium text-ink">
                {draft.destination
                  ? `${draft.destination.name} (${draft.destination.zoneName})`
                  : 'Awaiting verified landmark selection'}
              </dd>
            </div>
          </dl>
        </SurfaceCard>

        {/* Indicative Guidance Card */}
        <section className="rounded-2xl border border-status-warning-border bg-status-warning-soft p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-semibold tracking-wider text-status-warning uppercase">
              Indicative Guidance · Directional NGN
            </p>
            <StatusTag tone="warning">Guide only</StatusTag>
          </div>

          {draft.guidance ? (
            <div className="mt-3 space-y-2">
              <p className="text-3xl font-bold tracking-tight text-brand-navy tabular-nums">
                {formatNaira(draft.guidance.minFareNgn)} –{' '}
                {formatNaira(draft.guidance.maxFareNgn)}
              </p>
              <p className="text-xs text-ink-muted tabular-nums">
                Recommended reference: {formatNaira(draft.guidance.recommendedFareNgn)} ·{' '}
                {draft.guidance.directionLabel}
              </p>
            </div>
          ) : (
            <div className="mt-3 space-y-1.5">
              <p className="text-base font-semibold text-ink">
                No published directional fare guidance available yet
              </p>
              <p className="text-sm leading-relaxed text-ink-muted">
                Directional route and zone fare ranges are retrieved from administrator-configured pricing records. No placeholder or estimated amounts are shown before real guidance records are configured.
              </p>
            </div>
          )}
        </section>

        <NoticeBanner tone="success" title="Mutual agreement before trip starts">
          Guidance is not a fixed meter price. You propose your fare next, and an approved okada rider may accept or send one counteroffer. Payment is settled offline in cash after the trip.
        </NoticeBanner>

        <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-between">
          <Button variant="secondary" onClick={() => onStepChange('C03')}>
            Change destination
          </Button>
          <Button variant="accent" size="lg" onClick={() => onStepChange('C05')}>
            <span>Propose your fare</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>
    );
  }

  // C05 — Customer Fare Proposal (Step 04 / 05)
  if (step === 'C05') {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <StepProgressHeader
          step={4}
          totalSteps={5}
          title="Propose your fare"
          subtitle="Enter the whole Naira amount you want to offer for this okada journey."
          onBack={() => onStepChange('C04')}
          backLabel="Back to fare guidance"
        />

        <SurfaceCard>
          <div className="space-y-5">
            <div className="rounded-xl border border-hairline bg-canvas/60 p-4 text-xs sm:text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-ink">
                  {pickupDisplay || 'Pickup not set'} →{' '}
                  {draft.destination?.name ?? 'Destination not selected'}
                </span>
                <span className="text-ink-muted tabular-nums">
                  {draft.guidance
                    ? `Guide: ${formatNaira(draft.guidance.minFareNgn)}–${formatNaira(draft.guidance.maxFareNgn)}`
                    : 'No guidance band loaded'}
                </span>
              </div>
            </div>

            <FareInput
              id="customer-proposed-fare"
              label="Your proposed fare (NGN)"
              value={draft.proposedFareNgn}
              onChange={(val) => {
                setFareError(null);
                setSubmissionNotice(null);
                onDraftChange((prev) => ({ ...prev, proposedFareNgn: val }));
              }}
              placeholder="Enter whole amount"
              guidanceLabel="Whole Naira · Offline cash"
              helperText="Check your amount before sending. ZOGBEM does not charge in-app wallets or online payments."
              error={fareError ?? undefined}
            />

            {/* 3-Step Negotiation Explainer */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {[
                {
                  num: '01',
                  title: 'Send proposal',
                  body: 'Nearby approved riders in Free mode review your offer.',
                },
                {
                  num: '02',
                  title: 'Accept or 1× counter',
                  body: 'A rider can accept directly or send a single counteroffer.',
                },
                {
                  num: '03',
                  title: 'Confirm & pay cash',
                  body: 'Exact pickup unlocks only after agreement; settle offline.',
                },
              ].map((item) => (
                <div
                  key={item.num}
                  className="rounded-xl border border-hairline bg-canvas/40 p-3.5"
                >
                  <p className="text-xs font-bold text-brand-amber tabular-nums">
                    {item.num}
                  </p>
                  <p className="mt-1 text-sm font-semibold text-ink">{item.title}</p>
                  <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                    {item.body}
                  </p>
                </div>
              ))}
            </div>

            {submissionNotice && (
              <NoticeBanner tone="warning" title="Backend ride-request endpoint pending">
                {submissionNotice}
              </NoticeBanner>
            )}

            <NoticeBanner tone="info" title="Offline cash settlement">
              ZOGBEM does not process payments, wallets, or commissions. Arrange cash payment directly with your rider at the end of the trip.
            </NoticeBanner>

            <div className="flex flex-col-reverse gap-2.5 border-t border-hairline pt-4 sm:flex-row sm:justify-between">
              <Button variant="secondary" onClick={() => onStepChange('C04')}>
                Back to guidance
              </Button>
              <Button
                variant="accent"
                size="lg"
                onClick={handleValidateAndSubmitProposal}
              >
                <span>Send fare proposal</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </SurfaceCard>
      </div>
    );
  }

  // C06 — Finding a Rider (Step 05 / 05)
  const proposedInt = Number.parseInt(draft.proposedFareNgn, 10);
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <StepProgressHeader
        step={5}
        totalSteps={5}
        title="Finding an approved rider"
        subtitle="Waiting for a nearby available okada rider to review your fare proposal."
        rightSlot={<StatusTag tone="warning">No guaranteed match time</StatusTag>}
      />

      <SurfaceCard>
        <div className="flex flex-col items-center py-4 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-brand-amber bg-status-warning-soft text-brand-navy">
            <Clock className="h-7 w-7" aria-hidden="true" />
          </div>
          <h3 className="mt-4 text-lg font-bold text-ink">
            Request awaiting rider response
          </h3>
          <p className="mt-1.5 max-w-md text-sm leading-relaxed text-ink-muted">
            Match time is not guaranteed. Your exact pickup pin and phone number stay hidden until you and a rider mutually agree on the fare.
          </p>
        </div>

        <div className="mt-4 rounded-xl border border-hairline bg-canvas/50 p-4">
          <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
            Request Summary
          </p>
          <dl className="mt-3 space-y-2.5 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-ink-muted">Pickup area</dt>
              <dd className="text-right font-medium text-ink">
                {pickupDisplay || 'Not specified'}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-ink-muted">Destination</dt>
              <dd className="text-right font-medium text-ink">
                {draft.destination?.name ?? 'Not specified'}
              </dd>
            </div>
            <div className="flex justify-between gap-4 border-t border-hairline pt-2.5">
              <dt className="text-ink-muted">Proposed fare</dt>
              <dd className="font-bold text-brand-navy tabular-nums">
                {Number.isFinite(proposedInt) && proposedInt > 0
                  ? formatNaira(proposedInt)
                  : '—'}
              </dd>
            </div>
          </dl>
        </div>

        <div className="mt-4 space-y-3">
          <NoticeBanner tone="warning" title="Mutual agreement required">
            No trip is confirmed until both parties accept the fare. If a rider sends a counteroffer (maximum one), you will review and decide before anything starts.
          </NoticeBanner>

          <NoticeBanner tone="success" title="Privacy active">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-status-success" aria-hidden="true" />
              Exact pickup details and contact phone remain protected until agreement.
            </span>
          </NoticeBanner>
        </div>

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-end">
          <Button
            variant="outline-danger"
            size="lg"
            onClick={() => setCancelDialogOpen(true)}
          >
            Cancel request
          </Button>
        </div>
      </SurfaceCard>

      <ConfirmDialog
        open={cancelDialogOpen}
        onClose={() => setCancelDialogOpen(false)}
        onConfirm={() => {
          setCancelDialogOpen(false);
          onCancelPendingRequest?.();
          onStepChange('C01');
        }}
        title="Cancel this ride request?"
        description="Cancelling closes your request before any fare agreement is formed. No payment obligation applies."
        confirmLabel="Yes, cancel request"
        confirmVariant="danger"
      />
    </div>
  );
}
