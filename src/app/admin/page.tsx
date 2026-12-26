import { getServerAuthContext } from '@/lib/auth/server-auth';
import { isActiveAdminActor } from '@/lib/auth/access-control';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import {
  createAdminZonesStore,
  listAdminZonesWithStore,
} from '@/lib/admin/zones';
import {
  createAdminGeographyStore,
  listGeographyCatalogueWithStore,
} from '@/lib/admin/geography';
import {
  createAdminRiderReadStore,
  listAdminRiderApplicationsWithStore,
  listAdminRidersWithStore,
} from '@/lib/admin/rider-reviews';
import { listAdminAuditLogsWithClient } from '@/lib/admin/audit-logs';
import { AdminShell, type AdminInitialCounts } from '@/components/shells/AdminShell';
import type {
  AdminAuditRow,
  AdminGeographyCatalogueState,
  AdminRiderApplicationsListResponse,
  AdminRiderDirectoryListResponse,
  AdminZoneRow,
} from '@/components/admin/types';

export const dynamic = 'force-dynamic';

const EMPTY_GEOGRAPHY_CATALOGUE: AdminGeographyCatalogueState = {
  migrationReady: false,
  datasets: [],
  states: [],
  lgas: [],
  wards: [],
};

export default async function AdminPage() {
  const auth = await getServerAuthContext();
  const isAuthorizedAdmin = isActiveAdminActor(auth.actor);

  let counts: AdminInitialCounts | null = null;
  let zonesList: AdminZoneRow[] = [];
  let geographyCatalogue: AdminGeographyCatalogueState = EMPTY_GEOGRAPHY_CATALOGUE;
  let initialApplicationsQueue: AdminRiderApplicationsListResponse | null = null;
  let initialRiderDirectory: AdminRiderDirectoryListResponse | null = null;
  let auditLogEntries: AdminAuditRow[] = [];

  if (isAuthorizedAdmin) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const zonesStore = createAdminZonesStore(supabase);
      const geographyStore = createAdminGeographyStore(supabase);
      const riderReadStore = createAdminRiderReadStore(supabase);

      const [
        zonesCountRes,
        zonesDataRes,
        geographyRes,
        landmarks,
        invitations,
        riders,
        routePrices,
        zonePrices,
        auditLogsRes,
        applicationsQueueRes,
        riderDirectoryRes,
      ] = await Promise.all([
        supabase.from('zones').select('id', { count: 'exact', head: true }),
        listAdminZonesWithStore(zonesStore),
        listGeographyCatalogueWithStore(geographyStore),
        supabase.from('landmarks').select('id', { count: 'exact', head: true }),
        supabase.from('invitations').select('id', { count: 'exact', head: true }),
        supabase.from('riders').select('profile_id', { count: 'exact', head: true }),
        supabase
          .from('directional_route_prices')
          .select('id', { count: 'exact', head: true }),
        supabase
          .from('directional_zone_prices')
          .select('id', { count: 'exact', head: true }),
        listAdminAuditLogsWithClient(supabase, { limit: 100 }),
        listAdminRiderApplicationsWithStore(riderReadStore, {
          filter: 'all',
          page: 1,
          pageSize: 20,
        }),
        listAdminRidersWithStore(riderReadStore, {
          approvalStatus: 'all',
          verificationStatus: 'all',
          page: 1,
          pageSize: 20,
        }),
      ]);

      if (zonesDataRes.ok) {
        zonesList = zonesDataRes.zones;
      }

      if (geographyRes.ok) {
        geographyCatalogue = {
          migrationReady: geographyRes.migrationReady,
          datasets: geographyRes.datasets,
          states: geographyRes.states,
          lgas: geographyRes.lgas,
          wards: geographyRes.wards,
        };
      }

      if (auditLogsRes.ok) {
        auditLogEntries = auditLogsRes.entries;
      }

      if (applicationsQueueRes.ok) {
        initialApplicationsQueue = {
          applications: applicationsQueueRes.applications,
          pagination: applicationsQueueRes.pagination,
          summary: applicationsQueueRes.summary,
          pilotAreas: applicationsQueueRes.pilotAreas,
        };
      }

      if (riderDirectoryRes.ok) {
        initialRiderDirectory = {
          riders: riderDirectoryRes.riders,
          pagination: riderDirectoryRes.pagination,
          summary: riderDirectoryRes.summary,
          pilotAreas: riderDirectoryRes.pilotAreas,
        };
      }

      const appSummary = initialApplicationsQueue?.summary;
      const dirSummary = initialRiderDirectory?.summary;

      counts = {
        zones: zonesCountRes.count ?? zonesList.length,
        landmarks: landmarks.count ?? 0,
        invitations: invitations.count ?? 0,
        riders: riders.count ?? dirSummary?.totalRiders ?? 0,
        directionalRoutePrices: routePrices.count ?? 0,
        directionalZonePrices: zonePrices.count ?? 0,
        adminAuditLogs: auditLogsRes.ok ? auditLogsRes.totalCount : 0,
        pendingApplications: dirSummary?.pendingApproval ?? appSummary?.totalInQueue ?? 0,
        readyForApproval: appSummary?.readyForApproval ?? 0,
        legacyReviewRequired: appSummary?.legacyReview ?? dirSummary?.legacyReview ?? 0,
        approvedRiders: dirSummary?.approved ?? 0,
        suspendedRiders: dirSummary?.suspended ?? 0,
      };
    }
  }

  return (
    <AdminShell
      initialState={{
        dbConfigured: auth.dbConfigured,
        isAuthenticated: auth.isAuthenticated,
        isAuthorizedAdmin,
        fullName: auth.profile?.full_name ?? null,
        email: auth.email,
        counts,
        zones: zonesList,
        geographyCatalogue,
        initialApplicationsQueue,
        initialRiderDirectory,
        auditLogs: auditLogEntries,
      }}
    />
  );
}
