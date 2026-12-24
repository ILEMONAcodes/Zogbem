import { getServerAuthContext } from '@/lib/auth/server-auth';
import { RiderShell } from '@/components/shells/RiderShell';

export const dynamic = 'force-dynamic';

export default async function RiderPage() {
  const auth = await getServerAuthContext();

  return (
    <RiderShell
      initialState={{
        dbConfigured: auth.dbConfigured,
        isAuthenticated: auth.isAuthenticated,
        role: auth.profile?.role ?? null,
        accountStatus: auth.profile?.account_status ?? null,
        fullName: auth.profile?.full_name ?? null,
        approvalStatus: auth.rider?.approval_status ?? null,
        plateNumber: auth.rider?.plate_number ?? null,
        bikeModel: auth.rider?.bike_model ?? null,
        bikeColor: auth.rider?.bike_color ?? null,
        isOnline: auth.rider?.is_online ?? false,
      }}
    />
  );
}
