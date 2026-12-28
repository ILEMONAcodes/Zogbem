import type { NextRequest } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { handleAuthCallbackRequest } from '@/lib/auth/callback';

/**
 * Supabase Auth PKCE callback for rider email confirmation, Google OAuth, and
 * rider password recovery (`flow=rider_recovery`).
 * Exchanges the authorization code using SSR cookie handling and redirects ONLY
 * to fixed internal rider destinations (`/rider?application=complete` for ordinary
 * callbacks or `/rider/reset-password` for explicit recovery flows) on the
 * validated canonical public origin configured in `NEXT_PUBLIC_APP_URL`.
 *
 * Never derives the public origin from internal proxy request URLs or unvalidated
 * forwarding headers, never accepts arbitrary redirect targets, and never
 * provisions profiles or rider records.
 */
export async function GET(request: NextRequest) {
  return handleAuthCallbackRequest(request, {
    createSupabaseClient: createSupabaseServerClient,
  });
}
