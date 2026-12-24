'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Clock, LayoutDashboard, User } from 'lucide-react';
import { BrandWordmark } from '@/components/ui/BrandWordmark';
import { BottomNavBar, type BottomNavItem } from '@/components/ui/BottomNavBar';
import { Button } from '@/components/ui/Button';
import { StatusIndicator } from '@/components/ui/StatusIndicator';
import { SurfaceCard } from '@/components/ui/SurfaceCard';
import { RiderAuthScreens } from '@/components/rider/RiderAuthScreens';
import { RiderApplicationStatus } from '@/components/rider/RiderApplicationStatus';
import { RiderDashboard } from '@/components/rider/RiderDashboard';
import { RiderRequestNegotiation } from '@/components/rider/RiderRequestNegotiation';
import { RiderTripOperations } from '@/components/rider/RiderTripOperations';
import {
  RiderHistoryView,
  RiderProfileView,
} from '@/components/rider/RiderHistoryAndProfile';
import type {
  RiderActiveRideView,
  RiderAuthScreen,
  RiderHistoryItem,
  RiderRideStage,
  RiderTab,
} from '@/components/rider/types';
import type { AccountStatus, AppRole, RiderApprovalStatus } from '@/types/database';

export interface RiderInitialState {
  dbConfigured: boolean;
  isAuthenticated: boolean;
  role: AppRole | null;
  accountStatus: AccountStatus | null;
  fullName: string | null;
  approvalStatus: RiderApprovalStatus | null;
  plateNumber: string | null;
  bikeModel?: string | null;
  bikeColor?: string | null;
  isOnline: boolean;
}

interface RiderShellProps {
  initialState: RiderInitialState;
  initialActiveRide?: RiderActiveRideView | null;
  initialRideHistory?: RiderHistoryItem[];
}

const RIDER_NAV_ITEMS: BottomNavItem<RiderTab>[] = [
  { id: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
  { id: 'history', label: 'History', Icon: Clock },
  { id: 'profile', label: 'Profile', Icon: User },
];

function deriveRiderRideStage(ride: RiderActiveRideView): RiderRideStage {
  if (ride.status === 'completed') return 'R12';
  if (ride.status === 'in_progress') return 'R11';
  if (ride.status === 'rider_en_route') {
    return ride.pickupArrived ? 'R10' : 'R09';
  }
  if (ride.status === 'agreed') return 'R08';
  if (ride.riderCounterofferFareNgn !== null && ride.counterofferStatus === 'pending') {
    return 'R07';
  }
  return 'R05';
}

export function RiderShell({
  initialState,
  initialActiveRide = null,
  initialRideHistory = [],
}: RiderShellProps) {
  const router = useRouter();
  const [authScreen, setAuthScreen] = useState<RiderAuthScreen>('R04');
  const [activeTab, setActiveTab] = useState<RiderTab>('dashboard');
  const [activeRide, setActiveRide] = useState<RiderActiveRideView | null>(
    initialActiveRide
  );
  const [rideStageOverride, setRideStageOverride] = useState<RiderRideStage | null>(
    null
  );
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'warning' | 'danger';
    message: string;
  } | null>(null);

  async function handleLogin(email: string, password: string) {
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
          email,
          password,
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

  const currentRideStage = activeRide
    ? rideStageOverride ?? deriveRiderRideStage(activeRide)
    : null;

  return (
    <div
      className={`min-h-screen bg-canvas ${
        isApprovedRider ? 'pb-20 md:pb-12' : 'pb-12'
      }`}
    >
      {/* Top Bar: 3-zone contract; NEVER links to /admin */}
      <header className="sticky top-0 z-30 border-b border-hairline bg-surface/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-6 px-4 sm:h-16 sm:px-6 lg:px-8">
          <BrandWordmark href="/rider" />

          <nav
            aria-label="Rider navigation"
            className="hidden items-center gap-6 text-sm font-medium text-ink-muted md:flex"
          >
            {isApprovedRider ? (
              RIDER_NAV_ITEMS.map(({ id, label }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setActiveTab(id)}
                    aria-current={active ? 'page' : undefined}
                    className={`whitespace-nowrap shrink-0 border-b-2 py-1 transition-colors ${
                      active
                        ? 'border-brand-amber font-semibold text-brand-navy'
                        : 'border-transparent hover:text-brand-navy'
                    }`}
                  >
                    {label}
                  </button>
                );
              })
            ) : (
              <span className="whitespace-nowrap shrink-0 font-semibold text-brand-navy">
                Rider Portal
              </span>
            )}
            <Link
              href="/"
              className="whitespace-nowrap shrink-0 border-b-2 border-transparent py-1 transition-colors hover:text-brand-navy"
            >
              Customer App
            </Link>
          </nav>

          <div className="shrink-0">
            {initialState.isAuthenticated ? (
              <Button variant="secondary" size="sm" onClick={handleSignOut} disabled={busy}>
                Sign Out
              </Button>
            ) : (
              <Button
                variant={authScreen === 'R04' ? 'accent' : 'secondary'}
                size="sm"
                onClick={() => {
                  setAuthScreen(authScreen === 'R04' ? 'R02' : 'R04');
                  setFeedback(null);
                }}
              >
                {authScreen === 'R04' ? 'Apply to Ride' : 'Rider Sign In'}
              </Button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-7 lg:px-8">
        {/* Gate 1: Unauthenticated -> R04 Sign In or Corrected R02 Public Registration */}
        {!initialState.isAuthenticated && (
          <RiderAuthScreens
            screen={authScreen}
            onSwitchScreen={(next) => {
              setAuthScreen(next);
              setFeedback(null);
            }}
            dbConfigured={initialState.dbConfigured}
            busy={busy}
            feedback={feedback}
            onSignIn={handleLogin}
          />
        )}

        {/* Gate 2: Authenticated wrong role */}
        {initialState.isAuthenticated && !isRiderRole && (
          <div className="mx-auto max-w-xl">
            <SurfaceCard
              kicker="Access Control"
              title="Rider Portal Access Restricted"
              description="Your signed-in account does not hold an active rider role."
            >
              <div className="space-y-4">
                <StatusIndicator
                  tone="danger"
                  label="Role mismatch"
                  detail="Sign out and log in with an approved rider account."
                />
                <Button variant="secondary" fullWidth onClick={handleSignOut} disabled={busy}>
                  Sign out
                </Button>
              </div>
            </SurfaceCard>
          </div>
        )}

        {/* Gate 3: Authenticated Rider awaiting verification / approval (Corrected R03) */}
        {isRiderRole && !isApprovedRider && (
          <RiderApplicationStatus
            fullName={initialState.fullName}
            approvalStatus={initialState.approvalStatus}
            plateNumber={initialState.plateNumber}
            busy={busy}
            onSignOut={handleSignOut}
          />
        )}

        {/* Gate 4: Server-Verified Approved Rider Workspace (R01, R05-R14) */}
        {isApprovedRider && (
          <>
            {activeTab === 'dashboard' &&
              (activeRide && currentRideStage ? (
                currentRideStage === 'R05' ||
                currentRideStage === 'R06' ||
                currentRideStage === 'R07' ||
                currentRideStage === 'R08' ? (
                  <RiderRequestNegotiation
                    stage={currentRideStage}
                    ride={activeRide}
                    onReviewOffer={() => setRideStageOverride('R06')}
                    onBackToRequest={() => setRideStageOverride('R05')}
                    onReturnDashboard={() => {
                      setActiveRide(null);
                      setRideStageOverride(null);
                    }}
                    onReviewPickupDetails={() => setRideStageOverride('R09')}
                  />
                ) : (
                  <RiderTripOperations
                    stage={currentRideStage}
                    ride={activeRide}
                    onReturnDashboard={() => {
                      setActiveRide(null);
                      setRideStageOverride(null);
                    }}
                  />
                )
              ) : (
                <RiderDashboard
                  fullName={initialState.fullName}
                  plateNumber={initialState.plateNumber}
                  isOnline={initialState.isOnline}
                  completedTodayCount={null}
                />
              ))}

            {activeTab === 'history' && <RiderHistoryView rides={initialRideHistory} />}

            {activeTab === 'profile' && (
              <RiderProfileView
                fullName={initialState.fullName}
                plateNumber={initialState.plateNumber}
                bikeModel={initialState.bikeModel}
                bikeColor={initialState.bikeColor}
                isOnline={initialState.isOnline}
                busy={busy}
                onSignOut={handleSignOut}
              />
            )}
          </>
        )}
      </main>

      {/* 3-Tab Mobile Bottom Nav strictly for server-verified approved riders */}
      {isApprovedRider && (
        <BottomNavBar
          items={RIDER_NAV_ITEMS}
          activeId={activeTab}
          onSelect={(tab) => setActiveTab(tab)}
          ariaLabel="Mobile rider navigation"
        />
      )}
    </div>
  );
}
