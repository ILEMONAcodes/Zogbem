'use client';

import { useState } from 'react';
import { ArrowRight, CheckCircle2, Phone } from 'lucide-react';
import { PilotMapShell } from '@/components/map/PilotMapShell';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { NoticeBanner } from '@/components/ui/NoticeBanner';
import { StatusTag } from '@/components/ui/StatusTag';
import { StepProgressHeader } from '@/components/ui/StepProgressHeader';
import { SurfaceCard } from '@/components/ui/SurfaceCard';
import { TimelineStepper } from '@/components/ui/TimelineStepper';
import {
  formatRiderNaira,
  type RiderActiveRideView,
  type RiderRideStage,
} from '@/components/rider/types';

interface RiderTripOperationsProps {
  stage: Extract<RiderRideStage, 'R09' | 'R10' | 'R11' | 'R12'>;
  ride: RiderActiveRideView;
  onMarkArrived?: () => void;
  onStartTrip?: () => void;
  onCompleteTrip?: () => void;
  onReturnDashboard: () => void;
}

/**
 * R09 (Heading to Pickup 01/04), R10 (Arrived at Pickup 02/04),
 * R11 (Trip in Progress 03/04 with mandatory destination checkbox),
 * and R12 (Trip Completed 04/04).
 */
export function RiderTripOperations({
  stage,
  ride,
  onMarkArrived,
  onStartTrip,
  onCompleteTrip,
  onReturnDashboard,
}: RiderTripOperationsProps) {
  const [reachedDestination, setReachedDestination] = useState(false);
  const [confirmCompleteOpen, setConfirmCompleteOpen] = useState(false);
  const [pendingNotice, setPendingNotice] = useState<string | null>(null);

  const customerName = ride.matchedCustomerName ?? 'Customer';

  // R09 — Heading to Pickup (01 / 04)
  if (stage === 'R09') {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <StepProgressHeader
          step={1}
          totalSteps={4}
          tone="navy"
          title="Make your way to the pickup point."
          subtitle="The fare is agreed. Review the customer's exact pickup details before setting off."
          rightSlot={<StatusTag tone="success">Confirmed ride</StatusTag>}
        />

        <SurfaceCard padded={false} className="overflow-hidden p-3">
          <PilotMapShell
            heightClass="h-52 sm:h-60"
            caption="Ilorin pickup area context. Follow the unlocked pickup note below."
          />
        </SurfaceCard>

        <SurfaceCard>
          <div className="space-y-4">
            <div className="rounded-xl border border-status-success-border bg-status-success-soft/60 p-4">
              <p className="text-[11px] font-semibold tracking-wider text-status-success uppercase">
                Exact Pickup · Shared After Agreement
              </p>
              <p className="mt-1 text-sm font-semibold text-ink">
                {ride.exactPickupNote ?? ride.pickupAreaLabel}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-hairline bg-canvas/50 p-3.5">
                <p className="text-xs text-ink-muted">Agreed fare</p>
                <p className="mt-1 text-xl font-bold text-brand-navy tabular-nums">
                  {ride.agreedFareNgn !== null
                    ? formatRiderNaira(ride.agreedFareNgn)
                    : '—'}
                </p>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-xl border border-hairline bg-canvas/50 p-3.5">
                <div className="min-w-0">
                  <p className="text-xs text-ink-muted">Matched customer</p>
                  <p className="mt-1 truncate text-sm font-bold text-ink">
                    {customerName}
                  </p>
                </div>
                {ride.matchedCustomerPhone && (
                  <a
                    href={`tel:${ride.matchedCustomerPhone}`}
                    aria-label="Call customer"
                    className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg bg-brand-navy text-white hover:bg-brand-navy-hover"
                  >
                    <Phone className="h-4 w-4" aria-hidden="true" />
                  </a>
                )}
              </div>
            </div>

            <NoticeBanner tone="info" title="Next: mark your arrival">
              The trip has not started. Mark arrival yourself only once you reach the pickup point.
            </NoticeBanner>

            {pendingNotice && (
              <NoticeBanner tone="warning" title="Stage 3 lifecycle API pending">
                {pendingNotice}
              </NoticeBanner>
            )}

            <Button
              variant="accent"
              size="lg"
              fullWidth
              onClick={() => {
                if (onMarkArrived) {
                  onMarkArrived();
                } else {
                  setPendingNotice(
                    'Recording pickup arrival requires the Stage 3 ride-lifecycle transition API.'
                  );
                }
              }}
            >
              <span>Mark arrived at pickup</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </SurfaceCard>
      </div>
    );
  }

  // R10 — Arrived at Pickup (02 / 04)
  if (stage === 'R10') {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <StepProgressHeader
          step={2}
          totalSteps={4}
          tone="success"
          title="You're at the pickup point."
          subtitle={`Confirm the agreed pickup with ${customerName} before starting the trip.`}
          rightSlot={<StatusTag tone="warning">Trip not started</StatusTag>}
        />

        <SurfaceCard>
          <div className="space-y-4">
            <div className="rounded-xl border border-status-success-border bg-status-success-soft p-4">
              <p className="text-[11px] font-semibold tracking-wider text-status-success uppercase">
                Confirm Pickup
              </p>
              <p className="mt-1 text-sm font-semibold text-ink">
                {ride.exactPickupNote ?? ride.pickupAreaLabel}
              </p>
              <p className="mt-1 text-xs text-ink-muted">
                Destination: {ride.destinationLabel}
              </p>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-hairline bg-canvas/50 p-4">
              <div>
                <p className="text-xs text-ink-muted">Confirmed by both parties</p>
                <p className="text-xl font-bold text-brand-navy tabular-nums">
                  {ride.agreedFareNgn !== null
                    ? formatRiderNaira(ride.agreedFareNgn)
                    : '—'}
                </p>
              </div>
              {ride.matchedCustomerPhone && (
                <a
                  href={`tel:${ride.matchedCustomerPhone}`}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3.5 text-xs font-semibold text-brand-navy hover:bg-canvas"
                >
                  <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Contact</span>
                </a>
              )}
            </div>

            <NoticeBanner tone="warning" title="Starting is a separate step">
              Only start once the customer is ready at the agreed pickup location.
            </NoticeBanner>

            {pendingNotice && (
              <NoticeBanner tone="info" title="Stage 3 lifecycle API pending">
                {pendingNotice}
              </NoticeBanner>
            )}

            <Button
              variant="accent"
              size="lg"
              fullWidth
              onClick={() => {
                if (onStartTrip) {
                  onStartTrip();
                } else {
                  setPendingNotice(
                    'Starting the trip requires the Stage 3 server-enforced ride-lifecycle API.'
                  );
                }
              }}
            >
              <span>Start agreed trip</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </SurfaceCard>
      </div>
    );
  }

  // R11 — Trip in Progress (03 / 04)
  if (stage === 'R11') {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <StepProgressHeader
          step={3}
          totalSteps={4}
          tone="navy"
          title="Keep the destination in view."
          subtitle="Your fare stays as agreed for this trip."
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
                <p className="text-xs text-ink-muted">Agreed fare · Offline settlement</p>
                <p className="mt-0.5 text-2xl font-bold text-brand-navy tabular-nums">
                  {ride.agreedFareNgn !== null
                    ? formatRiderNaira(ride.agreedFareNgn)
                    : '—'}
                </p>
              </div>
              <StatusTag tone="success">Fare locked</StatusTag>
            </div>

            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between gap-4 border-b border-hairline pb-2.5">
                <dt className="text-ink-muted">Customer</dt>
                <dd className="font-semibold text-ink">{customerName}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-ink-muted">Destination</dt>
                <dd className="text-right font-semibold text-ink">
                  {ride.destinationLabel}
                </dd>
              </div>
            </dl>

            <NoticeBanner tone="warning" title="Complete only at the agreed destination">
              You will confirm once more before the trip is marked complete.
            </NoticeBanner>

            <label className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-xl border border-hairline bg-canvas/40 px-4 py-3 text-sm font-medium text-ink">
              <input
                type="checkbox"
                checked={reachedDestination}
                onChange={(e) => setReachedDestination(e.target.checked)}
                className="h-4 w-4 rounded border-hairline accent-brand-navy"
              />
              <span>I&apos;ve reached the agreed destination</span>
            </label>

            {pendingNotice && (
              <NoticeBanner tone="info" title="Stage 3 lifecycle API pending">
                {pendingNotice}
              </NoticeBanner>
            )}

            <Button
              variant="accent"
              size="lg"
              fullWidth
              disabled={!reachedDestination}
              onClick={() => setConfirmCompleteOpen(true)}
            >
              <span>Complete trip</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </SurfaceCard>

        <ConfirmDialog
          open={confirmCompleteOpen}
          onClose={() => setConfirmCompleteOpen(false)}
          onConfirm={() => {
            setConfirmCompleteOpen(false);
            if (onCompleteTrip) {
              onCompleteTrip();
            } else {
              setPendingNotice(
                'Completing the trip requires the Stage 3 server-enforced ride-lifecycle API.'
              );
            }
          }}
          title="Confirm trip completion?"
          description="Confirm that you have reached the agreed destination. You and the customer settle the agreed cash fare directly offline."
          confirmLabel="Confirm completion"
          confirmVariant="success"
        />
      </div>
    );
  }

  // R12 — Trip Completed (04 / 04)
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <StepProgressHeader
        step={4}
        totalSteps={4}
        tone="success"
        title="This trip is complete."
        subtitle="You confirmed trip completion. The journey is now closed."
        rightSlot={<StatusTag tone="success">Completed</StatusTag>}
      />

      <SurfaceCard kicker="Trip Summary" title="Completed journey">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-status-success">
            <span className="inline-flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Fare agreed
            </span>
            <span className="inline-flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Trip started
            </span>
            <span className="inline-flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Trip completed
            </span>
          </div>

          <dl className="space-y-2.5 text-sm">
            <div className="flex justify-between gap-4 border-b border-hairline pb-2.5">
              <dt className="text-ink-muted">Matched customer</dt>
              <dd className="font-medium text-ink">{customerName}</dd>
            </div>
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
            <div className="flex justify-between gap-4 pt-1">
              <dt className="font-medium text-ink">Final agreed fare</dt>
              <dd className="text-xl font-bold text-brand-navy tabular-nums">
                {ride.agreedFareNgn !== null
                  ? formatRiderNaira(ride.agreedFareNgn)
                  : '—'}
              </dd>
            </div>
          </dl>

          <NoticeBanner tone="warning" title="Payment is settled offline">
            The customer and rider arrange cash payment directly. ZOGBEM does not process or verify payment.
          </NoticeBanner>

          <Button
            variant="primary"
            size="lg"
            fullWidth
            onClick={onReturnDashboard}
          >
            <span>Return to rider dashboard</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </SurfaceCard>
    </div>
  );
}
