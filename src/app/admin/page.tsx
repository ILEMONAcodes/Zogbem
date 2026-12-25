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
import { AdminShell, type AdminInitialCounts } from '@/components/shells/AdminShell';
import type {
  AdminGeographyCatalogueState,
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

  if (isAuthorizedAdmin) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const zonesStore = createAdminZonesStore(supabase);
      const geographyStore = createAdminGeographyStore(supabase);
      const [
        zonesCountRes,
        zonesDataRes,
        geographyRes,
        landmarks,
        invitations,
        riders,
        routePrices,
        zonePrices,
        auditLogs,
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
        supabase.from('admin_audit_logs').select('id', { count: 'exact', head: true }),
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

      counts = {
        zones: zonesCountRes.count ?? zonesList.length,
        landmarks: landmarks.count ?? 0,
        invitations: invitations.count ?? 0,
        riders: riders.count ?? 0,
        directionalRoutePrices: routePrices.count ?? 0,
        directionalZonePrices: zonePrices.count ?? 0,
        adminAuditLogs: auditLogs.count ?? 0,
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
      }}
    />
  );
}
