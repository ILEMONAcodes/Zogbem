import { getCanonicalAppOrigin } from '@/config/env';

export const RIDER_OAUTH_CALLBACK_PATH = '/auth/callback';

export interface RiderGoogleOAuthClientLike {
  auth: {
    signInWithOAuth(credentials: {
      provider: 'google';
      options?: { redirectTo?: string };
    }): Promise<{ error: { message?: string } | null }>;
  };
}

/**
 * Constructs the canonical `/auth/callback` redirect URL for rider Google OAuth
 * and email verification using ONLY the validated `NEXT_PUBLIC_APP_URL` origin.
 * Never hard-codes preview URLs and never falls back to internal proxy origins
 * such as `http://0.0.0.0:3000`.
 */
export function buildRiderOAuthCallbackUrl(options?: {
  rawAppUrl?: string | undefined;
  nodeEnv?: string;
}): { ok: true; redirectTo: string } | { ok: false; error: string } {
  const originValidation = getCanonicalAppOrigin(options);
  if (!originValidation.ok) {
    return {
      ok: false,
      error:
        'Google sign-in is temporarily unavailable because the application origin is not configured.',
    };
  }

  const callbackUrl = new URL(
    RIDER_OAUTH_CALLBACK_PATH,
    originValidation.origin
  );
  return { ok: true, redirectTo: callbackUrl.toString() };
}

/**
 * Initiates Supabase Google OAuth for both returning riders (sign-in) and
 * first-time Google applicants (registration) through the single canonical
 * `/auth/callback` route. Never alters approval status, profiles, or roles.
 */
export async function startRiderGoogleOAuthWithClient(
  client: RiderGoogleOAuthClientLike | null,
  options?: { rawAppUrl?: string | undefined; nodeEnv?: string }
): Promise<{ ok: true; redirectTo: string } | { ok: false; error: string }> {
  if (!client) {
    return {
      ok: false,
      error: 'Authentication service is not configured in this environment.',
    };
  }

  const callbackCheck = buildRiderOAuthCallbackUrl(options);
  if (!callbackCheck.ok) {
    return callbackCheck;
  }

  try {
    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: callbackCheck.redirectTo,
      },
    });

    if (error) {
      return {
        ok: false,
        error:
          error.message || 'Unable to start Google sign-in right now. Please try again.',
      };
    }

    return { ok: true, redirectTo: callbackCheck.redirectTo };
  } catch {
    return {
      ok: false,
      error: 'Network error while connecting to Google sign-in. Please try again.',
    };
  }
}
