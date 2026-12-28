import { NextResponse } from 'next/server';
import { getCanonicalAppOrigin } from '@/config/env';
import {
  PASSWORD_RECOVERY_FLOW_PARAM,
  PASSWORD_RECOVERY_FLOW_VALUE,
  RIDER_RECOVERY_COOKIE_NAME,
  RIDER_RESET_PASSWORD_PATH,
} from '@/lib/auth/rider-password-recovery';

export const FIXED_CALLBACK_DESTINATION = '/rider?application=complete';
export const RIDER_RECOVERY_CALLBACK_DESTINATION = RIDER_RESET_PASSWORD_PATH;

const RECOVERY_COOKIE_MAX_AGE_SECONDS = 15 * 60;

export type AuthCallbackFlow = 'default' | 'rider_recovery';

export type AuthCallbackErrorCode =
  | 'verification_cancelled'
  | 'missing_code'
  | 'service_unavailable'
  | 'exchange_failed';

export interface AuthCallbackSupabaseLike {
  auth: {
    exchangeCodeForSession(code: string): Promise<{ error: unknown | null }>;
  };
}

export interface AuthCallbackDeps {
  createSupabaseClient: () => Promise<AuthCallbackSupabaseLike | null>;
  rawAppUrl?: string | undefined;
  nodeEnv?: string;
}

/**
 * Resolves the fixed callback flow strictly from the explicitly supported
 * `flow=rider_recovery` marker. Any other value falls back to the ordinary
 * rider registration/OAuth completion flow.
 */
export function resolveAuthCallbackFlow(searchParams: URLSearchParams): AuthCallbackFlow {
  return searchParams.get(PASSWORD_RECOVERY_FLOW_PARAM) ===
    PASSWORD_RECOVERY_FLOW_VALUE
    ? 'rider_recovery'
    : 'default';
}

/**
 * Constructs a fixed internal callback redirect URL using ONLY a validated
 * canonical public origin (from NEXT_PUBLIC_APP_URL).
 * Never accepts arbitrary redirect paths or query targets (`next`, `redirect`, `returnTo`).
 */
export function buildAuthCallbackRedirectUrl(
  canonicalOrigin: string,
  authError?: AuthCallbackErrorCode,
  flow: AuthCallbackFlow = 'default'
): URL {
  const fixedPath =
    flow === 'rider_recovery'
      ? RIDER_RECOVERY_CALLBACK_DESTINATION
      : FIXED_CALLBACK_DESTINATION;
  const destination = new URL(fixedPath, canonicalOrigin);
  if (authError) {
    destination.searchParams.set('auth_error', authError);
  }
  return destination;
}

function buildRecoveryRedirectResponse(
  destination: URL,
  canonicalOrigin: string,
  flow: AuthCallbackFlow,
  setRecoveryMarker: boolean
): NextResponse {
  const response = NextResponse.redirect(destination);

  if (flow === 'rider_recovery') {
    const isHttps = canonicalOrigin.startsWith('https://');
    response.cookies.set(
      RIDER_RECOVERY_COOKIE_NAME,
      setRecoveryMarker ? '1' : '',
      {
        httpOnly: true,
        path: RIDER_RESET_PASSWORD_PATH,
        maxAge: setRecoveryMarker ? RECOVERY_COOKIE_MAX_AGE_SECONDS : 0,
        sameSite: isHttps ? 'none' : 'lax',
        secure: isHttps,
      }
    );
  }

  return response;
}

/**
 * Handles the Supabase Auth PKCE callback for rider email verification, Google OAuth,
 * and rider password recovery (`flow=rider_recovery`).
 * - Redirects exclusively to the validated NEXT_PUBLIC_APP_URL canonical origin.
 * - Never derives the redirect origin from internal proxy request URLs (e.g. 0.0.0.0:3000)
 *   or unvalidated forwarding headers.
 * - Never trusts arbitrary `next`, `redirect`, or `returnTo` query parameters.
 */
export async function handleAuthCallbackRequest(
  request: Pick<Request, 'url'>,
  deps: AuthCallbackDeps
): Promise<NextResponse> {
  const originValidation = getCanonicalAppOrigin(
    'rawAppUrl' in deps
      ? { rawAppUrl: deps.rawAppUrl, nodeEnv: deps.nodeEnv }
      : { nodeEnv: deps.nodeEnv }
  );

  if (!originValidation.ok) {
    return NextResponse.json(
      {
        error: 'Authentication callback origin is not validly configured.',
        code: 'invalid_app_origin',
      },
      {
        status: 500,
        headers: {
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  let incomingUrl: URL;
  try {
    incomingUrl = new URL(request.url);
  } catch {
    return NextResponse.redirect(
      buildAuthCallbackRedirectUrl(originValidation.origin, 'missing_code', 'default')
    );
  }

  const flow = resolveAuthCallbackFlow(incomingUrl.searchParams);
  const code = incomingUrl.searchParams.get('code');
  const authErrorParam = incomingUrl.searchParams.get('error');

  if (authErrorParam) {
    return buildRecoveryRedirectResponse(
      buildAuthCallbackRedirectUrl(
        originValidation.origin,
        'verification_cancelled',
        flow
      ),
      originValidation.origin,
      flow,
      false
    );
  }

  if (!code) {
    return buildRecoveryRedirectResponse(
      buildAuthCallbackRedirectUrl(originValidation.origin, 'missing_code', flow),
      originValidation.origin,
      flow,
      false
    );
  }

  const supabase = await deps.createSupabaseClient();
  if (!supabase) {
    return buildRecoveryRedirectResponse(
      buildAuthCallbackRedirectUrl(
        originValidation.origin,
        'service_unavailable',
        flow
      ),
      originValidation.origin,
      flow,
      false
    );
  }

  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    return buildRecoveryRedirectResponse(
      buildAuthCallbackRedirectUrl(originValidation.origin, 'exchange_failed', flow),
      originValidation.origin,
      flow,
      false
    );
  }

  return buildRecoveryRedirectResponse(
    buildAuthCallbackRedirectUrl(originValidation.origin, undefined, flow),
    originValidation.origin,
    flow,
    flow === 'rider_recovery'
  );
}
