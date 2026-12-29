import { getVerifiedCustomerSession } from '@/lib/auth/customer-session';
import { createSupabaseCustomerServerClient } from '@/lib/supabase/server';
import {
  loadCustomerCoverageCatalogWithClient,
  type CustomerActiveServiceZone,
  type CustomerCoverageSupabaseClient,
} from '@/lib/marketplace/customer-coverage';
import { loadCustomerRidesBundle } from '@/lib/marketplace/customer-views';
import { CustomerShell } from '@/components/shells/CustomerShell';
import type {
  CustomerActiveRideView,
  CustomerDestinationOption,
  CustomerRideHistoryItem,
} from '@/components/customer/types';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function CustomerHomePage() {
  const { session, dbConfigured } = await getVerifiedCustomerSession();

  let initialActiveZones: CustomerActiveServiceZone[] = [];
  let initialDestinations: CustomerDestinationOption[] = [];
  let initialActiveRide: CustomerActiveRideView | null = null;
  let initialRideHistory: CustomerRideHistoryItem[] = [];

  if (dbConfigured) {
    const supabase = await createSupabaseCustomerServerClient();
    if (supabase) {
      const catalogResult = await loadCustomerCoverageCatalogWithClient(
        supabase as unknown as CustomerCoverageSupabaseClient
      );
      if (catalogResult.ok) {
        initialActiveZones = catalogResult.data.zones;
        initialDestinations = catalogResult.data.destinations;
      }

      if (session?.customerId) {
        const bundle = await loadCustomerRidesBundle(supabase, session.customerId);
        initialActiveRide = bundle.activeRide;
        initialRideHistory = bundle.history;
      }
    }
  }

  return (
    <CustomerShell
      initialSession={{
        dbConfigured,
        authenticated: Boolean(session),
        userId: session?.userId ?? null,
        customerId: session?.customerId ?? null,
        isAnonymous: session?.isAnonymous ?? false,
        displayName: session?.displayName ?? null,
        contactPhone: session?.contactPhone ?? null,
        phoneVerified: session?.phoneVerified ?? false,
      }}
      initialActiveZones={initialActiveZones}
      initialDestinations={initialDestinations}
      initialActiveRide={initialActiveRide}
      initialRideHistory={initialRideHistory}
    />
  );
}
