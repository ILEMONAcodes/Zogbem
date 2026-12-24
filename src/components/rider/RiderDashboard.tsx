'use client';

import { useState } from 'react';
import { Bike, CheckCircle2, MapPin, Radio, ShieldCheck } from 'lucide-react';
import { BRAND_CONFIG } from '@/config/brand';
import { PilotMapShell } from '@/components/map/PilotMapShell';
import { KpiMetricCard } from '@/components/ui/KpiMetricCard';
import { NoticeBanner } from '@/components/ui/NoticeBanner';
import { SegmentedToggle } from '@/components/ui/SegmentedToggle';
import { StatusTag } from '@/components/ui/StatusTag';
import { SurfaceCard } from '@/components/ui/SurfaceCard';

interface RiderDashboardProps {
  fullName: string | null;
  plateNumber: string | null;
  isOnline: boolean;
  completedTodayCount: number | null;
}

/**
 * R01 — Approved Rider Dashboard.
 * Preserves real server state (isOnline) and honestly discloses that Free/Busy 30-min
 * expiry & foreground GPS sync APIs are pending Stage 2/3 backend implementation.
 */
export function RiderDashboard({
  fullName,
  plateNumber,
  isOnline,
  completedTodayCount,
}: RiderDashboardProps) {
  const [availabilityNotice, setAvailabilityNotice] = useState<string | null>(null);
  const currentMode: 'free' | 'busy' = isOnline ? 'free' : 'busy';

  function handleAvailabilityAttempt(next: 'free' | 'busy') {
    if (next === currentMode) return;
    setAvailabilityNotice(
      'Switching Free/Busy availability with 30-minute server-side expiry requires the Stage 2 rider availability API. Your persisted status remains unchanged.'
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {/* Navy Top Rider Profile Header */}
      <section className="rounded-2xl bg-brand-navy p-5 text-white sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/12 text-brand-amber">
              <Bike className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-lg font-bold tracking-tight sm:text-xl">
                  {fullName ?? 'Approved Rider'}
                </h1>
                <span className="rounded bg-brand-amber px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-brand-navy uppercase">
                  Rider
                </span>
              </div>
              <p className="mt-0.5 text-xs text-white/80">
                Okada {plateNumber ? `#${plateNumber}` : '· Plate pending'} ·{' '}
                {BRAND_CONFIG.pilotArea.city} Pilot
              </p>
            </div>
          </div>

          <StatusTag tone={isOnline ? 'success' : 'neutral'}>
            {isOnline ? 'Free · Ready' : 'Busy · Offline'}
          </StatusTag>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
        <div className="space-y-5 lg:col-span-7">
          {/* Availability Status Card */}
          <SurfaceCard
            kicker="Availability Status"
            title={isOnline ? 'Free · Ready for Rides' : 'Busy · Not Taking Requests'}
            action={
              <StatusTag tone={isOnline ? 'success' : 'neutral'}>
                {isOnline ? 'Free' : 'Busy'}
              </StatusTag>
            }
          >
            <div className="space-y-4">
              <SegmentedToggle<'free' | 'busy'>
                ariaLabel="Rider availability status"
                fullWidth
                activeTone={currentMode === 'free' ? 'success' : 'navy'}
                value={currentMode}
                onChange={handleAvailabilityAttempt}
                options={[
                  { value: 'free', label: 'Free' },
                  { value: 'busy', label: 'Busy' },
                ]}
              />

              <p className="text-xs leading-relaxed text-ink-muted">
                Free availability automatically expires after 30 minutes on the server unless refreshed with an active foreground location signal.
              </p>

              {availabilityNotice && (
                <NoticeBanner tone="warning" title="Availability update API pending">
                  {availabilityNotice}
                </NoticeBanner>
              )}
            </div>
          </SurfaceCard>

          {/* GPS Signal Card */}
          <SurfaceCard>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-navy-soft text-brand-navy">
                  <Radio className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-ink">
                    Foreground GPS · {BRAND_CONFIG.pilotArea.city}
                  </p>
                  <p className="text-xs text-ink-muted">
                    Foreground location sync activates with Stage 2 rider telemetry.
                  </p>
                </div>
              </div>
              <StatusTag tone="neutral">Standby</StatusTag>
            </div>
          </SurfaceCard>

          {/* Empty Active Request Card with 3 micro-tiles (Mode / GPS / Settlement) */}
          <SurfaceCard
            kicker="Incoming Queue"
            title="No active ride request"
            description="Stay in Free mode with foreground GPS active once dispatch launches. Nearby customer fare proposals will appear here for you to accept or counter."
          >
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-xl border border-hairline bg-canvas/60 p-3 text-center">
                <p className="text-[11px] font-medium text-ink-muted">Mode</p>
                <p className="mt-1 text-sm font-bold text-ink">
                  {isOnline ? 'Free' : 'Busy'}
                </p>
              </div>
              <div className="rounded-xl border border-hairline bg-canvas/60 p-3 text-center">
                <p className="text-[11px] font-medium text-ink-muted">GPS</p>
                <p className="mt-1 text-sm font-bold text-ink">Standby</p>
              </div>
              <div className="rounded-xl border border-hairline bg-canvas/60 p-3 text-center">
                <p className="text-[11px] font-medium text-ink-muted">Settlement</p>
                <p className="mt-1 text-sm font-bold text-ink">Cash</p>
              </div>
            </div>
          </SurfaceCard>
        </div>

        {/* Right Column: KPIs & Pilot Map */}
        <div className="space-y-5 lg:col-span-5">
          <div className="grid grid-cols-2 gap-3">
            <KpiMetricCard
              label="Completed Today"
              value={completedTodayCount ?? 0}
              detail="Okada trips settled"
              icon={<CheckCircle2 className="h-4 w-4 text-status-success" aria-hidden="true" />}
              tone="navy"
            />
            <KpiMetricCard
              label="Account Status"
              value="Approved"
              detail={`${BRAND_CONFIG.pilotArea.city} Pilot Active`}
              icon={<ShieldCheck className="h-4 w-4 text-status-success" aria-hidden="true" />}
              tone="success"
            />
          </div>

          <SurfaceCard
            kicker="Pilot Boundary"
            title={`${BRAND_CONFIG.pilotArea.city} Service Area`}
            action={<MapPin className="h-4 w-4 text-ink-muted" aria-hidden="true" />}
          >
            <PilotMapShell
              heightClass="h-56"
              caption="General Ilorin okada pilot viewport. Exact customer pickup points remain masked until fare agreement."
            />
          </SurfaceCard>
        </div>
      </div>
    </div>
  );
}
