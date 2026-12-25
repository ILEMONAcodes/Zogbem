import { getServerAuthContext } from '@/lib/auth/server-auth';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getActivePilotAreasWithClient } from '@/lib/rider/application';
import { RiderShell } from '@/components/shells/RiderShell';

export const dynamic = 'force-dynamic';

const ALLOWED_CALLBACK_ERRORS = new Set([
  'verification_cancelled',
  'missing_code',
  'service_unavailable',
  'exchange_failed',
]);

function readSingleQueryParam(
  value: string | string[] | undefined
): string | null {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return null;
}

export default async function RiderPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [auth, resolvedParams, supabase] = await Promise.all([
    getServerAuthContext(),
    searchParams,
    createSupabaseServerClient(),
  ]);

  const pilotAreasResult = supabase
    ? await getActivePilotAreasWithClient(supabase)
    : {
        activePilotAreas: [],
        status: 'unavailable' as const,
        autoSelectedCode: null,
      };

  const applicationParam = readSingleQueryParam(resolvedParams.application);
  const rawAuthError = readSingleQueryParam(resolvedParams.auth_error);
  const authCallbackError =
    rawAuthError && ALLOWED_CALLBACK_ERRORS.has(rawAuthError)
      ? rawAuthError
      : null;

  return (
    <RiderShell
      initialState={{
        dbConfigured: auth.dbConfigured,
        isAuthenticated: auth.isAuthenticated,
        isAnonymous: auth.isAnonymous,
        email: auth.email,
        emailVerified: auth.emailVerified,
        authFullName: auth.authFullName,
        role: auth.profile?.role ?? null,
        accountStatus: auth.profile?.account_status ?? null,
        fullName: auth.profile?.full_name ?? null,
        approvalStatus: auth.rider?.approval_status ?? null,
        verificationStatus: auth.rider?.verification_status ?? null,
        contactVerificationChannel:
          auth.rider?.contact_verification_channel ?? null,
        legacyVerificationReviewRequired:
          auth.rider?.legacy_verification_review_required ?? false,
        rejectionReason: auth.rider?.rejection_reason ?? null,
        pilotAreaCode: auth.rider?.pilot_area_code ?? null,
        plateNumber: auth.rider?.plate_number ?? null,
        bikeModel: auth.rider?.bike_model ?? null,
        bikeColor: auth.rider?.bike_color ?? null,
        isOnline: auth.rider?.is_online ?? false,
        activePilotAreas: pilotAreasResult.activePilotAreas,
        pilotAreaStatus: pilotAreasResult.status,
        autoSelectedPilotAreaCode: pilotAreasResult.autoSelectedCode,
        initialApplicationMode: applicationParam === 'complete',
        authCallbackError,
      }}
    />
  );
}
