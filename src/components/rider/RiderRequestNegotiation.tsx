'use client';

import { useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Clock, Phone, XCircle } from 'lucide-react';
import { PilotMapShell } from '@/components/map/PilotMapShell';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { FareInput } from '@/components/ui/FareInput';
import { NoticeBanner } from '@/components/ui/NoticeBanner';
import { StatusTag } from '@/components/ui/StatusTag';
import { SurfaceCard } from '@/components/ui/SurfaceCard';
import {
  formatRiderNaira,
  type RiderActiveRideView,
  type RiderRideStage,
} from '@/components/rider/types';

interface RiderRequestNegotiationProps {
  stage: Extract<RiderRideStage, 'R05' | 'R06' | 'R07' | 'R08'>;
  ride: RiderActiveRideView;
  onReviewOffer: () => void;
  onBackToRequest: () => void;
  onAcceptOriginal?: () => void;
  onDeclineRequest?: () => void;
  onSendCounteroffer?: (amountNgn: number) => void;
  onReturnDashboard: () => void;
  onReviewPickupDetails: () => void;
}

/**
 * R05 (Incoming Ride Request), R06 (Accept/Decline/1x Counteroffer),
 * R07 (Counteroffer Waiting), and R08 (Confirmed Ride unlocking exact pickup & phone).
 */
export function RiderRequestNegotiation({
  stage,
  ride,
  onReviewOffer,
  onBackToRequest,
  onAcceptOriginal,
  onDeclineRequest,
  onSendCounteroffer,
  onReturnDashboard,
  onReviewPickupDetails,
}: RiderRequestNegotiationProps) {
  const [counterFare, setCounterFare] = useState('');
  const [counterError, setCounterError] = useState<string | null>(null);
  const [declineDialogOpen, setDeclineDialogOpen] = useState(false);
  const [pendingNotice, setPendingNotice] = useState<string | null>(null);

  // R05 — Incoming Ride Request
  if (stage === 'R05') {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <section className="rounded-2xl bg-brand-navy p-5 text-white sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold tracking-wider text-brand-amber uppercase">
              New Request · Ready for Review
            </span>
            <StatusTag tone="success">Free</StatusTag>
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight">
            A ride request came in.
          </h1>
          <p className="mt-1.5 text-sm text-white/80">
            Review the journey area and the customer&apos;s proposed fare before choosing your response.
          </p>
        </section>

        <SurfaceCard kicker="Requested Journey" title="Pickup area to destination">
          <div className="space-y-4">
            <PilotMapShell
              heightClass="h-48 sm:h-56"
              caption="Area context only. No exact pickup pin or customer phone is shown before fare agreement."
            />

            <div className="space-y-3">
              <div className="flex items-start gap-3 rounded-xl border border-hairline bg-canvas/50 p-3.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-navy text-xs font-bold text-white tabular-nums">
                  01
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
                    Start · Pickup Area
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-ink">
                    {ride.pickupAreaLabel}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    Exact pickup point shared after agreement
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-xl border border-hairline bg-canvas/50 p-3.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-amber text-xs font-bold text-brand-navy tabular-nums">
                  02
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
                    End · Destination
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-ink">
                    {ride.destinationLabel}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-warning-border bg-status-warning-soft p-4">
              <div>
                <p className="text-[11px] font-semibold tracking-wider text-status-warning uppercase">
                  Customer&apos;s Proposed Fare
                </p>
                <p className="mt-0.5 text-xs text-ink-muted">Offline cash settlement</p>
              </div>
              <p className="text-2xl font-bold text-brand-navy tabular-nums">
                {formatRiderNaira(ride.customerProposedFareNgn)}
              </p>
            </div>

            <Button variant="accent" size="lg" fullWidth onClick={onReviewOffer}>
              <span>Review and respond</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </SurfaceCard>
      </div>
    );
  }

  // R06 — Request Response / Counteroffer (1x rule)
  if (stage === 'R06') {
    function handleSubmitCounter() {
      const parsed = Number.parseInt(counterFare, 10);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        setCounterError('Enter an amount above zero in whole Nigerian Naira.');
        return;
      }
      setCounterError(null);
      if (onSendCounteroffer) {
        onSendCounteroffer(parsed);
      } else {
        setPendingNotice(
          'Submitting a rider counteroffer requires the Stage 3 offer API.'
        );
      }
    }

    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <div>
          <button
            type="button"
            onClick={onBackToRequest}
            className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-semibold text-brand-navy hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Request details</span>
          </button>
          <p className="mt-2 text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
            Your Decision
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink">
            How would you like to respond?
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Choose one response to the customer&apos;s proposed fare.
          </p>
        </div>

        <SurfaceCard
          kicker="Customer's Offer"
          title="Original proposed fare"
          action={<StatusTag tone="navy">Original</StatusTag>}
        >
          <div className="space-y-4">
            <div className="flex items-baseline justify-between rounded-xl border border-hairline bg-canvas/50 p-4">
              <span className="text-xs font-medium text-ink-muted">
                Proposed before trip begins
              </span>
              <span className="text-2xl font-bold text-brand-navy tabular-nums">
                {formatRiderNaira(ride.customerProposedFareNgn)}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Button
                variant="accent"
                size="lg"
                fullWidth
                onClick={() => {
                  if (onAcceptOriginal) {
                    onAcceptOriginal();
                  } else {
                    setPendingNotice(
                      'Accepting the offer binds to the atomic public.accept_ride_offer() RPC in Stage 3.'
                    );
                  }
                }}
              >
                <span>Accept this fare</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button
                variant="outline-danger"
                size="lg"
                fullWidth
                onClick={() => setDeclineDialogOpen(true)}
              >
                Decline the request
              </Button>
            </div>
          </div>
        </SurfaceCard>

        <SurfaceCard
          kicker="Or Suggest a Different Fare"
          title="Make one counteroffer"
          description="The customer will decide whether to accept or decline your suggested fare."
        >
          <div className="space-y-4">
            <FareInput
              id="rider-counteroffer-amount"
              label="Your counteroffer (NGN)"
              value={counterFare}
              onChange={(val) => {
                setCounterFare(val);
                setCounterError(null);
                setPendingNotice(null);
              }}
              placeholder="Enter amount"
              guidanceLabel={`Original: ${formatRiderNaira(ride.customerProposedFareNgn)}`}
              helperText="Enter a whole amount in naira. Check the amount before sending."
              error={counterError ?? undefined}
            />

            <NoticeBanner tone="warning" title="1× counteroffer rule">
              Only one counteroffer is permitted. Sending it does not confirm the ride—wait for the customer to accept before heading to pickup.
            </NoticeBanner>

            {pendingNotice && (
              <NoticeBanner tone="info" title="Stage 3 backend required">
                {pendingNotice}
              </NoticeBanner>
            )}

            <Button
              variant="primary"
              size="lg"
              fullWidth
              onClick={handleSubmitCounter}
            >
              <span>Send counteroffer</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </SurfaceCard>

        <ConfirmDialog
          open={declineDialogOpen}
          onClose={() => setDeclineDialogOpen(false)}
          onConfirm={() => {
            setDeclineDialogOpen(false);
            if (onDeclineRequest) {
              onDeclineRequest();
            } else {
              setPendingNotice(
                'Declining a ride request requires the Stage 3 offer-response API.'
              );
            }
          }}
          title="Decline this ride request?"
          description="Declining closes this request for you without starting a ride."
          confirmLabel="Decline request"
          confirmVariant="danger"
        />
      </div>
    );
  }

  // R07 — Counteroffer Sent / Waiting
  if (stage === 'R07') {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <section className="rounded-2xl border border-status-warning-border bg-status-warning-soft p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold tracking-wider text-status-warning uppercase">
              Counteroffer Sent
            </span>
            <StatusTag tone="warning">Waiting</StatusTag>
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-ink">
            Waiting on the customer&apos;s decision.
          </h1>
          <p className="mt-1.5 text-sm text-ink-muted">
            You&apos;ve sent your one counteroffer. There is no agreement yet—do not start the trip.
          </p>
        </section>

        <SurfaceCard kicker="Fare Offers" title="Same ride request">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-hairline bg-canvas/60 p-4">
              <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
                Their offer · Original
              </p>
              <p className="mt-2 text-2xl font-bold text-ink tabular-nums">
                {formatRiderNaira(ride.customerProposedFareNgn)}
              </p>
            </div>
            <div className="rounded-xl border border-brand-navy-border bg-brand-navy-soft p-4">
              <p className="text-[11px] font-semibold tracking-wider text-brand-navy uppercase">
                Your counteroffer · Sent
              </p>
              <p className="mt-2 text-2xl font-bold text-brand-navy tabular-nums">
                {ride.riderCounterofferFareNgn !== null
                  ? formatRiderNaira(ride.riderCounterofferFareNgn)
                  : '—'}
              </p>
            </div>
          </div>

          <div className="mt-5 space-y-2.5 border-t border-hairline pt-4">
            <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
              What happens next
            </p>
            <ul className="space-y-2 text-sm text-ink-muted">
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-status-success" aria-hidden="true" />
                <span><strong className="text-ink">They accept:</strong> Fare agreed — exact pickup &amp; customer phone unlock.</span>
              </li>
              <li className="flex items-center gap-2">
                <XCircle className="h-4 w-4 shrink-0 text-status-danger" aria-hidden="true" />
                <span><strong className="text-ink">They decline:</strong> Request closes and you return to dashboard.</span>
              </li>
              <li className="flex items-center gap-2">
                <Clock className="h-4 w-4 shrink-0 text-status-warning" aria-hidden="true" />
                <span><strong className="text-ink">Request expires:</strong> Request closes automatically without agreement.</span>
              </li>
            </ul>
          </div>

          <div className="mt-6">
            <Button variant="secondary" fullWidth onClick={onReturnDashboard}>
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Return to dashboard</span>
            </Button>
          </div>
        </SurfaceCard>
      </div>
    );
  }

  // R08 — Confirmed Ride (Exact pickup & customer phone unlocked)
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <section className="rounded-2xl bg-status-success p-5 text-white sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold tracking-wider text-white/90 uppercase">
            Fare Agreement Complete
          </span>
          <StatusTag tone="success">Confirmed</StatusTag>
        </div>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">
          It&apos;s a confirmed ride.
        </h1>
        <p className="mt-1.5 text-sm text-white/90">
          You and the customer agreed on the fare. Review the unlocked pickup details before heading to pickup.
        </p>
      </section>

      <SurfaceCard>
        <div className="space-y-5">
          <div className="grid grid-cols-3 items-center rounded-xl border border-status-success-border bg-status-success-soft px-4 py-3 text-center text-xs font-semibold text-status-success">
            <span>CUSTOMER</span>
            <span className="rounded-md bg-status-success px-2 py-1 text-white">
              AGREED
            </span>
            <span>YOU</span>
          </div>

          <div className="flex items-baseline justify-between rounded-xl border border-hairline bg-canvas/50 p-4">
            <div>
              <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
                Agreed fare
              </p>
              <p className="mt-0.5 text-xs text-ink-muted">
                Payment is settled offline at trip end
              </p>
            </div>
            <p className="text-3xl font-bold text-brand-navy tabular-nums">
              {ride.agreedFareNgn !== null ? formatRiderNaira(ride.agreedFareNgn) : '—'}
            </p>
          </div>

          <div className="space-y-3">
            <div className="rounded-xl border border-status-success-border bg-status-success-soft/60 p-4">
              <p className="text-[11px] font-semibold tracking-wider text-status-success uppercase">
                Exact Pickup · Shared After Agreement
              </p>
              <p className="mt-1 text-sm font-semibold text-ink">
                {ride.exactPickupNote ?? ride.pickupAreaLabel}
              </p>
            </div>

            <div className="rounded-xl border border-hairline p-4">
              <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
                Destination
              </p>
              <p className="mt-1 text-sm font-semibold text-ink">
                {ride.destinationLabel}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline p-4">
              <div>
                <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
                  Matched Customer · Visible After Agreement
                </p>
                <p className="mt-1 text-sm font-bold text-ink">
                  {ride.matchedCustomerName ?? 'Matched Customer'}
                </p>
                <p className="text-xs text-ink-muted tabular-nums">
                  {ride.matchedCustomerPhone ?? 'Phone number not supplied'}
                </p>
              </div>
              {ride.matchedCustomerPhone && (
                <a
                  href={`tel:${ride.matchedCustomerPhone}`}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-brand-navy px-4 text-xs font-semibold text-white hover:bg-brand-navy-hover"
                >
                  <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Call customer</span>
                </a>
              )}
            </div>
          </div>

          <NoticeBanner tone="warning" title="Before the trip">
            Confirm pickup with the customer. The trip begins only after you reach pickup and both parties are ready.
          </NoticeBanner>

          <Button
            variant="accent"
            size="lg"
            fullWidth
            onClick={onReviewPickupDetails}
          >
            <span>Review pickup details</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </SurfaceCard>
    </div>
  );
}
