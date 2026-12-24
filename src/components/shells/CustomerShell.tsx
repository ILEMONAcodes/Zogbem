'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Clock, HelpCircle, Home, User } from 'lucide-react';
import { BrandWordmark } from '@/components/ui/BrandWordmark';
import { BottomNavBar, type BottomNavItem } from '@/components/ui/BottomNavBar';
import { Button } from '@/components/ui/Button';
import { CustomerDiscoveryFlow } from '@/components/customer/CustomerDiscoveryFlow';
import {
  CustomerActiveRideFlow,
  deriveCustomerActiveStage,
} from '@/components/customer/CustomerActiveRideFlow';
import { CustomerRidesHistory } from '@/components/customer/CustomerRidesHistory';
import {
  CustomerHelpView,
  CustomerProfileView,
} from '@/components/customer/CustomerProfileAndHelp';
import type {
  CustomerActiveRideView,
  CustomerActiveStage,
  CustomerDestinationOption,
  CustomerDiscoveryStep,
  CustomerHistoryItem,
  CustomerRideDraft,
  CustomerTab,
} from '@/components/customer/types';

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
  initialActiveRide?: CustomerActiveRideView | null;
  initialDestinations?: CustomerDestinationOption[];
  initialRideHistory?: CustomerHistoryItem[];
}

const CUSTOMER_NAV_ITEMS: BottomNavItem<CustomerTab>[] = [
  { id: 'home', label: 'Home', Icon: Home },
  { id: 'rides', label: 'Rides', Icon: Clock },
  { id: 'help', label: 'Help', Icon: HelpCircle },
  { id: 'profile', label: 'Profile', Icon: User },
];

export function CustomerShell({
  initialSession,
  initialActiveRide = null,
  initialDestinations = [],
  initialRideHistory = [],
}: CustomerShellProps) {
  const [session, setSession] = useState<CustomerInitialSession>(initialSession);
  const [displayName, setDisplayName] = useState(initialSession.displayName ?? '');
  const [contactPhone, setContactPhone] = useState(initialSession.contactPhone ?? '');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'warning' | 'danger';
    message: string;
  } | null>(null);

  const [activeTab, setActiveTab] = useState<CustomerTab>('home');
  const [discoveryStep, setDiscoveryStep] = useState<CustomerDiscoveryStep>('C01');
  const [activeRide, setActiveRide] = useState<CustomerActiveRideView | null>(
    initialActiveRide
  );
  const [activeStageOverride, setActiveStageOverride] =
    useState<CustomerActiveStage | null>(null);

  const [draft, setDraft] = useState<CustomerRideDraft>({
    pickupCoords: null,
    pickupNote: '',
    pickupConfirmed: false,
    destination: null,
    guidance: null,
    proposedFareNgn: '',
  });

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

  const activeStage = activeRide
    ? activeStageOverride ?? deriveCustomerActiveStage(activeRide)
    : null;

  return (
    <div className="min-h-screen bg-canvas pb-20 md:pb-12">
      {/* Top Bar: 3-zone contract; NEVER links to /admin */}
      <header className="sticky top-0 z-30 border-b border-hairline bg-surface/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-6 px-4 sm:h-16 sm:px-6 lg:px-8">
          <BrandWordmark href="/" />

          <nav
            aria-label="Customer navigation"
            className="hidden items-center gap-6 text-sm font-medium text-ink-muted md:flex"
          >
            {CUSTOMER_NAV_ITEMS.map(({ id, label }) => {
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
            })}
            <Link
              href="/rider"
              className="whitespace-nowrap shrink-0 border-b-2 border-transparent py-1 transition-colors hover:text-brand-navy"
            >
              Rider Portal
            </Link>
          </nav>

          <div className="shrink-0">
            {session.authenticated ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setActiveTab('profile')}
              >
                {session.displayName?.trim() || 'Guest Profile'}
              </Button>
            ) : (
              <Button
                variant="accent"
                size="sm"
                onClick={handleStartOrUpdateSession}
                disabled={busy}
              >
                {busy ? (
                  'Starting...'
                ) : (
                  <>
                    <span className="sm:hidden">Guest</span>
                    <span className="hidden sm:inline">Start Guest Session</span>
                  </>
                )}
              </Button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-7 lg:px-8">
        {activeTab === 'home' &&
          (activeRide && activeStage ? (
            <CustomerActiveRideFlow
              stage={activeStage}
              ride={activeRide}
              onProceedToTracking={() => setActiveStageOverride('C09')}
              onOpenFeedback={() => setActiveStageOverride('C13')}
              onReturnHome={() => {
                setActiveRide(null);
                setActiveStageOverride(null);
                setDiscoveryStep('C01');
              }}
            />
          ) : (
            <CustomerDiscoveryFlow
              step={discoveryStep}
              onStepChange={setDiscoveryStep}
              draft={draft}
              onDraftChange={setDraft}
              dbConfigured={session.dbConfigured}
              sessionAuthenticated={session.authenticated}
              verifiedDestinations={initialDestinations}
              onStartSessionPrompt={() => setActiveTab('profile')}
            />
          ))}

        {activeTab === 'rides' && (
          <CustomerRidesHistory
            rides={initialRideHistory}
            sessionAuthenticated={session.authenticated}
            onStartRequest={() => {
              setActiveTab('home');
              setDiscoveryStep('C01');
            }}
          />
        )}

        {activeTab === 'help' && <CustomerHelpView />}

        {activeTab === 'profile' && (
          <CustomerProfileView
            session={session}
            displayName={displayName}
            contactPhone={contactPhone}
            busy={busy}
            feedback={feedback}
            onDisplayNameChange={setDisplayName}
            onContactPhoneChange={setContactPhone}
            onSaveSession={handleStartOrUpdateSession}
            onEndSession={handleEndSession}
          />
        )}
      </main>

      {/* Standardized 4-tab mobile bottom nav: Home / Rides / Help / Profile */}
      <BottomNavBar
        items={CUSTOMER_NAV_ITEMS}
        activeId={activeTab}
        onSelect={(tab) => setActiveTab(tab)}
        ariaLabel="Mobile customer navigation"
      />
    </div>
  );
}
