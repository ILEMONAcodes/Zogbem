'use client';

import { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Phone,
  ShieldCheck,
  Star,
  XCircle,
} from 'lucide-react';
import { PilotMapShell } from '@/components/map/PilotMapShell';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { NoticeBanner } from '@/components/ui/NoticeBanner';
import { StatusTag } from '@/components/ui/StatusTag';
import { StepProgressHeader } from '@/components/ui/StepProgressHeader';
import { SurfaceCard } from '@/components/ui/SurfaceCard';
import { TimelineStepper } from '@/components/ui/TimelineStepper';
import {
  formatNaira,
  type CustomerActiveRideView,
  type CustomerActiveStage,
} from '@/components/customer/types';

interface CustomerActiveRideFlowProps {
  stage: CustomerActiveStage;
  ride: CustomerActiveRideView;
  onAcceptCounteroffer?: () => void;
  onDeclineCounteroffer?: () => void;
  onProceedToTracking?: () => void;
  onOpenFeedback?: () => void;
  onSubmitFeedback?: (rating: number, comment: string) => void;
  onReturnHome: () => void;
}

export function deriveCustomerActiveStage(
  ride: CustomerActiveRideView
): CustomerActiveStage {
  if (ride.status === 'cancelled' || ride.status === 'expired') return 'C14';
  if (ride.status === 'completed') {
    return ride.feedbackSubmitted ? 'C12' : 'C12';
  }
  if (ride.status === 'in_progress') return 'C11';
  if (ride.status === 'rider_en_route') {
    return ride.pickupArrived ? 'C10' : 'C09';
  }
  if (ride.status === 'agreed') return 'C08';
  return 'C07';
}

export function CustomerActiveRideFlow({
  stage,
  ride,
  onAcceptCounteroffer,
  onDeclineCounteroffer,
  onProceedToTracking,
  onOpenFeedback,
  onSubmitFeedback,
  onReturnHome,
}: CustomerActiveRideFlowProps) {
  const [declineOpen, setDeclineOpen] = useState(false);
  const [rating, setRating] = useState<number>(0);
  const [comment, setComment] = useState('');
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  // C07 — Rider Counteroffer Review
  if (stage === 'C07') {
    const counterFare = ride.riderCounterofferFareNgn;
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <section className="rounded-2xl bg-brand-navy p-5 text-white sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold tracking-wider text-brand-amber uppercase">
              Rider Counteroffer · 1× Final Round
            </span>
            <StatusTag tone="warning">Response needed</StatusTag>
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-balance">
            A rider suggested a different fare.
          </h1>
          <p className="mt-1.5 text-sm text-white/80">
            Review the rider&apos;s single counteroffer. Accepting creates a confirmed fare agreement; declining closes this request.
          </p>
        </section>

        <SurfaceCard kicker="Fare Comparison" title="Your proposal vs. rider counteroffer">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-hairline bg-canvas/60 p-4">
              <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
                Your original proposal
              </p>
              <p className="mt-2 text-2xl font-bold text-ink tabular-nums">
                {formatNaira(ride.customerProposedFareNgn)}
              </p>
            </div>
            <div className="rounded-xl border border-status-warning-border bg-status-warning-soft p-4">
              <p className="text-[11px] font-semibold tracking-wider text-status-warning uppercase">
                Rider&apos;s counteroffer (1×)
              </p>
              <p className="mt-2 text-2xl font-bold text-brand-navy tabular-nums">
                {counterFare !== null ? formatNaira(counterFare) : '—'}
              </p>
            </div>
          </div>

          <dl className="mt-4 space-y-2 border-t border-hairline pt-4 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-ink-muted">Pickup area</dt>
              <dd className="text-right font-medium text-ink">{ride.pickupAreaLabel}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-ink-muted">Destination</dt>
              <dd className="text-right font-medium text-ink">{ride.destinationLabel}</dd>
            </div>
          </dl>

          <div className="mt-4 space-y-3">
            <NoticeBanner tone="warning" title="One counteroffer maximum">
              No additional counteroffer rounds or in-app chat are permitted. Either accept this fare or decline to close the request.
            </NoticeBanner>
            <NoticeBanner tone="success" title="Exact pickup still protected">
              Your exact pickup point and phone number remain masked until you accept.
            </NoticeBanner>
            {actionNotice && (
              <NoticeBanner tone="info" title="Backend action pending">
                {actionNotice}
              </NoticeBanner>
            )}
          </div>

          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-between">
            <Button
              variant="outline-danger"
              size="lg"
              onClick={() => setDeclineOpen(true)}
            >
              Decline &amp; close request
            </Button>
            <Button
              variant="accent"
              size="lg"
              onClick={() => {
                if (onAcceptCounteroffer) {
                  onAcceptCounteroffer();
                } else {
                  setActionNotice(
                    'Counteroffer acceptance binds to the atomic public.accept_ride_offer() RPC in Stage 3.'
                  );
                }
              }}
            >
              <span>Accept counteroffer</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </SurfaceCard>

        <ConfirmDialog
          open={declineOpen}
          onClose={() => setDeclineOpen(false)}
          onConfirm={() => {
            setDeclineOpen(false);
            if (onDeclineCounteroffer) {
              onDeclineCounteroffer();
            } else {
              setActionNotice(
                'Declining a counteroffer requires the Stage 3 offer-response endpoint.'
              );
            }
          }}
          title="Decline this counteroffer?"
          description="Declining closes this ride request without a match or fare agreement."
          confirmLabel="Decline request"
          confirmVariant="danger"
        />
      </div>
    );
  }

  // C08 — Confirmed Fare Agreement
  if (stage === 'C08') {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <section className="rounded-2xl bg-status-success p-5 text-white sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold tracking-wider text-white/90 uppercase">
              Fare Agreement Complete
            </span>
            <CheckCircle2 className="h-5 w-5 text-white" aria-hidden="true" />
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight">
            It&apos;s a confirmed okada ride.
          </h1>
          <p className="mt-1.5 text-sm text-white/90">
            Both you and your approved rider confirmed the fare. Your exact pickup details are now shared with your matched rider.
          </p>
        </section>

        <SurfaceCard>
          <div className="space-y-5">
            {/* Mutual Agreement Bar */}
            <div className="grid grid-cols-3 items-center rounded-xl border border-status-success-border bg-status-success-soft px-4 py-3 text-center text-xs font-semibold text-status-success">
              <span>YOU</span>
              <span className="rounded-md bg-status-success px-2 py-1 text-white">
                AGREED
              </span>
              <span>RIDER</span>
            </div>

            <div className="flex flex-wrap items-baseline justify-between gap-3 rounded-xl border border-hairline bg-canvas/50 p-4">
              <div>
                <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
                  Confirmed fare
                </p>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Settled offline in cash at trip completion
                </p>
              </div>
              <p className="text-3xl font-bold text-brand-navy tabular-nums">
                {ride.agreedFareNgn !== null ? formatNaira(ride.agreedFareNgn) : '—'}
              </p>
            </div>

            {ride.matchedRider && (
              <div className="rounded-xl border border-hairline p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
                      Matched Approved Rider
                    </p>
                    <p className="mt-1 text-base font-bold text-ink">
                      {ride.matchedRider.firstName}
                    </p>
                    <p className="text-xs text-ink-muted">
                      Okada
                      {ride.matchedRider.plateNumber
                        ? ` · ${ride.matchedRider.plateNumber}`
                        : ''}
                      {ride.matchedRider.bikeColor
                        ? ` · ${ride.matchedRider.bikeColor}`
                        : ''}
                    </p>
                  </div>
                  <StatusTag tone="success">Approved rider</StatusTag>
                </div>
              </div>
            )}

            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between gap-4 border-b border-hairline pb-2.5">
                <dt className="text-ink-muted">Exact pickup (unlocked)</dt>
                <dd className="text-right font-medium text-ink">
                  {ride.exactPickupNote ?? ride.pickupAreaLabel}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-ink-muted">Destination</dt>
                <dd className="text-right font-medium text-ink">
                  {ride.destinationLabel}
                </dd>
              </div>
            </dl>

            <NoticeBanner tone="info" title="Offline cash payment">
              Arrange payment directly at the end of the trip. ZOGBEM does not process or verify payments.
            </NoticeBanner>

            <Button
              variant="accent"
              size="lg"
              fullWidth
              onClick={onProceedToTracking ?? onReturnHome}
            >
              <span>Track rider arrival</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </SurfaceCard>
      </div>
    );
  }

  // C09 — Rider Heading to Pickup (01 / 04)
  if (stage === 'C09') {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <StepProgressHeader
          step={1}
          totalSteps={4}
          tone="navy"
          title="Your rider is heading to pickup"
          subtitle="Stay near your confirmed pickup point. The trip has not started yet."
          rightSlot={<StatusTag tone="success">Confirmed ride</StatusTag>}
        />

        <SurfaceCard padded={false} className="overflow-hidden p-3">
          <PilotMapShell
            heightClass="h-56 sm:h-64"
            caption="Pickup area context in Ilorin. Your matched rider now has access to your pickup note."
          />
        </SurfaceCard>

        <SurfaceCard>
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4 border-b border-hairline pb-4">
              <div>
                <p className="text-xs text-ink-muted">Confirmed fare</p>
                <p className="text-xl font-bold text-brand-navy tabular-nums">
                  {ride.agreedFareNgn !== null ? formatNaira(ride.agreedFareNgn) : '—'}
                </p>
              </div>
              <StatusTag tone="navy">Offline cash</StatusTag>
            </div>

            {ride.matchedRider && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-canvas/50 p-3.5">
                <div>
                  <p className="text-sm font-semibold text-ink">
                    {ride.matchedRider.firstName}
                  </p>
                  <p className="text-xs text-ink-muted">
                    Okada {ride.matchedRider.plateNumber ? `· ${ride.matchedRider.plateNumber}` : ''}
                  </p>
                </div>
                {ride.matchedRider.contactPhone && (
                  <a
                    href={`tel:${ride.matchedRider.contactPhone}`}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3.5 text-xs font-semibold text-brand-navy hover:bg-canvas"
                  >
                    <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Call rider</span>
                  </a>
                )}
              </div>
            )}

            <NoticeBanner tone="info" title="Next: rider marks arrival">
              Your rider will confirm arrival when they reach the pickup point. Only approved riders can advance pickup arrival and trip start states.
            </NoticeBanner>
          </div>
        </SurfaceCard>
      </div>
    );
  }

  // C10 — Rider Arrived at Pickup (02 / 04)
  if (stage === 'C10') {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <StepProgressHeader
          step={2}
          totalSteps={4}
          tone="success"
          title="Your rider has arrived at pickup"
          subtitle="Meet your matched rider and verify the okada details before starting."
          rightSlot={<StatusTag tone="warning">Trip not started</StatusTag>}
        />

        <SurfaceCard>
          <div className="space-y-4">
            <div className="rounded-xl border border-status-success-border bg-status-success-soft p-4">
              <p className="text-xs font-semibold tracking-wider text-status-success uppercase">
                Confirm Pickup Details
              </p>
              <p className="mt-1 text-sm font-medium text-ink">
                {ride.exactPickupNote ?? ride.pickupAreaLabel}
              </p>
              <p className="mt-1 text-xs text-ink-muted">
                Destination: {ride.destinationLabel}
              </p>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-hairline p-4">
              <div>
                <p className="text-xs text-ink-muted">Agreed fare (locked)</p>
                <p className="text-xl font-bold text-brand-navy tabular-nums">
                  {ride.agreedFareNgn !== null ? formatNaira(ride.agreedFareNgn) : '—'}
                </p>
              </div>
              {ride.matchedRider && (
                <div className="text-right">
                  <p className="text-sm font-semibold text-ink">
                    {ride.matchedRider.firstName}
                  </p>
                  <p className="text-xs text-ink-muted">
                    {ride.matchedRider.plateNumber ?? 'Okada'}
                  </p>
                </div>
              )}
            </div>

            <NoticeBanner tone="warning" title="Trip starts separately">
              The trip begins only once you and your rider confirm readiness at the pickup point. Your agreed fare will not change during the ride.
            </NoticeBanner>
          </div>
        </SurfaceCard>
      </div>
    );
  }

  // C11 — Trip in Progress (03 / 04)
  if (stage === 'C11') {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <StepProgressHeader
          step={3}
          totalSteps={4}
          tone="navy"
          title="Trip in progress"
          subtitle="Your fare stays locked at the mutually agreed amount."
          rightSlot={<StatusTag tone="navy">In progress</StatusTag>}
        />

        <SurfaceCard>
          <div className="space-y-5">
            <TimelineStepper
              orientation="horizontal"
              steps={[
                { id: 'agreed', label: 'Agreed', state: 'complete' },
                { id: 'arrived', label: 'Arrived', state: 'complete' },
                { id: 'in_trip', label: 'In Trip', state: 'current' },
                { id: 'complete', label: 'Complete', state: 'upcoming' },
              ]}
            />

            <div className="flex items-center justify-between rounded-xl border border-hairline bg-canvas/50 p-4">
              <div>
                <p className="text-xs text-ink-muted">Agreed fare · Offline cash</p>
                <p className="mt-0.5 text-2xl font-bold text-brand-navy tabular-nums">
                  {ride.agreedFareNgn !== null ? formatNaira(ride.agreedFareNgn) : '—'}
                </p>
              </div>
              <StatusTag tone="success">Fare locked</StatusTag>
            </div>

            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between gap-4 border-b border-hairline pb-2.5">
                <dt className="text-ink-muted">Destination</dt>
                <dd className="text-right font-semibold text-ink">
                  {ride.destinationLabel}
                </dd>
              </div>
              {ride.matchedRider && (
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-muted">Rider</dt>
                  <dd className="text-right font-medium text-ink">
                    {ride.matchedRider.firstName}
                    {ride.matchedRider.plateNumber
                      ? ` · ${ride.matchedRider.plateNumber}`
                      : ''}
                  </dd>
                </div>
              )}
            </dl>

            <NoticeBanner tone="info" title="Destination completion">
              Your rider will confirm completion upon arriving at the agreed destination. Settle the agreed cash fare directly afterward.
            </NoticeBanner>
          </div>
        </SurfaceCard>
      </div>
    );
  }

  // C12 — Trip Completed (04 / 04)
  if (stage === 'C12') {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <StepProgressHeader
          step={4}
          totalSteps={4}
          tone="success"
          title="This trip is complete"
          subtitle="Your okada journey is now closed."
          rightSlot={<StatusTag tone="success">Completed</StatusTag>}
        />

        <SurfaceCard kicker="Trip Summary" title="Completed journey">
          <div className="space-y-4">
            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between gap-4 border-b border-hairline pb-2.5">
                <dt className="text-ink-muted">Pickup</dt>
                <dd className="text-right font-medium text-ink">
                  {ride.exactPickupNote ?? ride.pickupAreaLabel}
                </dd>
              </div>
              <div className="flex justify-between gap-4 border-b border-hairline pb-2.5">
                <dt className="text-ink-muted">Destination</dt>
                <dd className="text-right font-medium text-ink">
                  {ride.destinationLabel}
                </dd>
              </div>
              {ride.matchedRider && (
                <div className="flex justify-between gap-4 border-b border-hairline pb-2.5">
                  <dt className="text-ink-muted">Rider</dt>
                  <dd className="text-right font-medium text-ink">
                    {ride.matchedRider.firstName}
                  </dd>
                </div>
              )}
              <div className="flex justify-between gap-4 pt-1">
                <dt className="font-medium text-ink">Final agreed fare</dt>
                <dd className="text-xl font-bold text-brand-navy tabular-nums">
                  {ride.agreedFareNgn !== null ? formatNaira(ride.agreedFareNgn) : '—'}
                </dd>
              </div>
            </dl>

            <NoticeBanner tone="warning" title="Payment is settled offline">
              Arrange cash payment directly with your rider. ZOGBEM does not process, hold, or verify payments.
            </NoticeBanner>

            <div className="flex flex-col gap-2.5 pt-2 sm:flex-row sm:justify-between">
              <Button variant="secondary" size="lg" onClick={onReturnHome}>
                Return home
              </Button>
              {!ride.feedbackSubmitted && onOpenFeedback && (
                <Button variant="accent" size="lg" onClick={onOpenFeedback}>
                  <span>Share trip feedback</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>
        </SurfaceCard>
      </div>
    );
  }

  // C13 — Post-Trip Feedback
  if (stage === 'C13') {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <SurfaceCard
          kicker="Post-Trip Feedback"
          title="How was your okada journey?"
          description="One immutable feedback record can be submitted per completed ride to help maintain Ilorin pilot quality."
        >
          <div className="space-y-5">
            <div>
              <p className="text-sm font-semibold text-ink">Overall rating</p>
              <div
                role="radiogroup"
                aria-label="Trip rating from 1 to 5"
                className="mt-2.5 grid grid-cols-5 gap-2"
              >
                {[1, 2, 3, 4, 5].map((score) => {
                  const selected = rating === score;
                  return (
                    <button
                      key={score}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setRating(score)}
                      className={`flex min-h-[48px] flex-col items-center justify-center rounded-xl border text-sm font-bold tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-amber ${
                        selected
                          ? 'border-brand-amber bg-status-warning-soft text-brand-navy'
                          : 'border-hairline bg-surface text-ink-muted hover:bg-canvas'
                      }`}
                    >
                      <Star
                        className={`h-4 w-4 ${
                          selected ? 'fill-brand-amber text-brand-amber' : 'text-ink-muted'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="mt-0.5 text-xs">{score}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="customer-feedback-comment"
                className="block text-sm font-medium text-ink"
              >
                Optional comment
              </label>
              <textarea
                id="customer-feedback-comment"
                rows={4}
                maxLength={500}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Share anything helpful about punctuality, pickup clarity, or ride safety..."
                className="w-full rounded-xl border border-hairline bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted/70 focus:border-brand-navy focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-amber"
              />
              <p className="text-right text-xs text-ink-muted tabular-nums">
                {comment.length} / 500
              </p>
            </div>

            {actionNotice && (
              <NoticeBanner tone="warning" title="Feedback submission pending">
                {actionNotice}
              </NoticeBanner>
            )}

            <div className="flex flex-col-reverse gap-2.5 border-t border-hairline pt-4 sm:flex-row sm:justify-between">
              <Button variant="secondary" onClick={onReturnHome}>
                Skip for now
              </Button>
              <Button
                variant="accent"
                size="lg"
                disabled={rating < 1}
                onClick={() => {
                  if (onSubmitFeedback) {
                    onSubmitFeedback(rating, comment.trim());
                  } else {
                    setActionNotice(
                      'Persisting post-trip feedback requires the Stage 3 feedback endpoint.'
                    );
                  }
                }}
              >
                Submit feedback
              </Button>
            </div>
          </div>
        </SurfaceCard>
      </div>
    );
  }

  // C14 — Cancelled or Expired Request
  const isExpired = ride.status === 'expired';
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <section
        className={`rounded-2xl border p-5 sm:p-6 ${
          isExpired
            ? 'border-status-warning-border bg-status-warning-soft'
            : 'border-status-danger-border bg-status-danger-soft'
        }`}
      >
        <div className="flex items-center gap-2.5">
          {isExpired ? (
            <Clock className="h-5 w-5 text-status-warning" aria-hidden="true" />
          ) : (
            <XCircle className="h-5 w-5 text-status-danger" aria-hidden="true" />
          )}
          <StatusTag tone={isExpired ? 'warning' : 'danger'}>
            {isExpired ? 'Request expired' : 'Request cancelled'}
          </StatusTag>
        </div>
        <h1 className="mt-3 text-2xl font-bold tracking-tight text-ink">
          {isExpired
            ? 'No rider matched before the request expired.'
            : 'This ride request was cancelled.'}
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
          {ride.cancellationReason ??
            (isExpired
              ? 'Availability varies across the Ilorin pilot area. You can adjust your fare proposal and try again.'
              : 'This request closed without starting a trip.')}
        </p>
      </section>

      <SurfaceCard kicker="Closed Request" title="Request details">
        <dl className="space-y-2.5 text-sm">
          <div className="flex justify-between gap-4 border-b border-hairline pb-2.5">
            <dt className="text-ink-muted">Pickup area</dt>
            <dd className="text-right font-medium text-ink">{ride.pickupAreaLabel}</dd>
          </div>
          <div className="flex justify-between gap-4 border-b border-hairline pb-2.5">
            <dt className="text-ink-muted">Destination</dt>
            <dd className="text-right font-medium text-ink">{ride.destinationLabel}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-ink-muted">Proposed fare</dt>
            <dd className="font-semibold text-ink tabular-nums">
              {formatNaira(ride.customerProposedFareNgn)}
            </dd>
          </div>
        </dl>

        <div className="mt-4">
          <NoticeBanner tone="success" title="No payment obligation">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-status-success" aria-hidden="true" />
              No fare agreement or payment obligation applies to a cancelled or expired request.
            </span>
          </NoticeBanner>
        </div>

        <div className="mt-6">
          <Button variant="accent" size="lg" fullWidth onClick={onReturnHome}>
            Start a new request
          </Button>
        </div>
      </SurfaceCard>
    </div>
  );
}
