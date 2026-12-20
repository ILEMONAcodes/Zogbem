import { getServerAuthContext } from '@/lib/auth/server-auth';
import { isActiveAdminActor } from '@/lib/auth/access-control';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { AdminShell, type AdminInitialCounts } from '@/components/shells/AdminShell';

export const dynamic = 'force-dynamic';

export default async function AdminPage() {
  const auth = await getServerAuthContext();
  const isAuthorizedAdmin = isActiveAdminActor(auth.actor);

  let counts: AdminInitialCounts | null = null;

  if (isAuthorizedAdmin) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const [zones, landmarks, invitations, riders, routePrices, zonePrices, auditLogs] =
        await Promise.all([
          supabase.from('zones').select('id', { count: 'exact', head: true }),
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

      counts = {
        zones: zones.count ?? 0,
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
      }}
    />
  );
}
