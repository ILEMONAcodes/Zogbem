/**
 * RIDER GOOGLE SIGN-IN & APPROVAL PRESERVATION REGRESSION TESTS
 *
 * Verifies consistent "Continue with Google" support on both Rider Sign-In (R04)
 * and Rider Registration (R02) using the single Supabase Google OAuth flow and
 * canonical `/auth/callback`, while strictly preserving ZOGBEM's manual rider
 * approval/verification gates, no-duplicate-profile guarantees, password recovery,
 * and anonymous customer isolation.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildRiderOAuthCallbackUrl,
  startRiderGoogleOAuthWithClient,
  type RiderGoogleOAuthClientLike,
} from '../src/lib/auth/rider-oauth';
import {
  FIXED_CALLBACK_DESTINATION,
  handleAuthCallbackRequest,
} from '../src/lib/auth/callback';
import {
  deriveRiderPortalAccessState,
  submitRiderApplicationWithClient,
  type RiderRpcSupabaseLike,
} from '../src/lib/rider/application';
import { hasCompletedOperationalVerification } from '../src/lib/marketplace/matching';

const ROOT = process.cwd();
const PREVIEW_ORIGIN =
  'https://ais-dev-preview-example-123456.europe-west2.run.app';
const VERCEL_PROD_ORIGIN = 'https://zogbem.vercel.app';

function readProjectFile(relativePath: string): string {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

function collectFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, acc);
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
      acc.push(full);
    }
  }
  return acc;
}

test('Rider Google Sign-In UI: both R04 sign-in and R02 registration show "Continue with Google" using one shared OAuth implementation, keeping email sign-in and Forgot password?', () => {
  const riderAuth = readProjectFile('src/components/rider/RiderAuthScreens.tsx');

  const r04Start = riderAuth.indexOf("if (screen === 'R04'");
  const step2Start = riderAuth.indexOf('if (isAuthenticatedApplicant)');
  const step1Start = riderAuth.indexOf(
    '// R02 Step 1 — Unauthenticated Public Rider Registration'
  );
  assert.ok(r04Start > 0 && step2Start > r04Start && step1Start > step2Start);

  const r04Section = riderAuth.slice(r04Start, step2Start);
  const r02Step1Section = riderAuth.slice(step1Start);

  // Both R04 (sign-in) and R02 (registration) display "Continue with Google" with loading state
  assert.match(r04Section, /Continue with Google/);
  assert.match(r04Section, /Redirecting to Google\.\.\./);
  assert.match(r04Section, /handleGoogleContinue\('signin'\)/);
  assert.match(r04Section, /Forgot password\?/);
  assert.match(r04Section, /handleLoginSubmit/);

  assert.match(r02Step1Section, /Continue with Google/);
  assert.match(r02Step1Section, /Redirecting to Google\.\.\./);
  assert.match(r02Step1Section, /handleGoogleContinue\('register'\)/);

  // Single shared signInWithOAuth implementation (no duplicate OAuth implementation) and duplicate-click ref guard
  const oauthCallMatches = riderAuth.match(/auth\.signInWithOAuth\(/g) ?? [];
  assert.equal(oauthCallMatches.length, 1);
  assert.match(riderAuth, /oauthSubmittingRef/);

  // Never hard-codes any AI Studio preview URL or window.location.origin for OAuth redirect
  assert.doesNotMatch(riderAuth, /run\.app/);
  assert.doesNotMatch(riderAuth, /window\.location\.origin/);
});

test('Rider Google OAuth Implementation: uses validated canonical NEXT_PUBLIC_APP_URL with /auth/callback and handles errors cleanly', async () => {
  assert.deepEqual(
    buildRiderOAuthCallbackUrl({
      rawAppUrl: PREVIEW_ORIGIN,
      nodeEnv: 'development',
    }),
    { ok: true, redirectTo: `${PREVIEW_ORIGIN}/auth/callback` }
  );
  assert.deepEqual(
    buildRiderOAuthCallbackUrl({
      rawAppUrl: VERCEL_PROD_ORIGIN,
      nodeEnv: 'production',
    }),
    { ok: true, redirectTo: `${VERCEL_PROD_ORIGIN}/auth/callback` }
  );

  // Rejects internal proxy origins, missing origins, and non-HTTPS prod origins
  for (const badOrigin of [
    undefined,
    'http://0.0.0.0:3000',
    'http://zogbem.vercel.app',
    'https://zogbem.vercel.app/extra-path',
  ]) {
    assert.equal(
      buildRiderOAuthCallbackUrl({
        rawAppUrl: badOrigin,
        nodeEnv: 'production',
      }).ok,
      false
    );
  }

  // Calls supabase.auth.signInWithOAuth with provider: 'google' and canonical redirectTo
  const calls: Array<{ provider: string; redirectTo?: string }> = [];
  const okClient: RiderGoogleOAuthClientLike = {
    auth: {
      async signInWithOAuth({ provider, options }) {
        calls.push({ provider, redirectTo: options?.redirectTo });
        return { error: null };
      },
    },
  };

  const okRes = await startRiderGoogleOAuthWithClient(okClient, {
    rawAppUrl: PREVIEW_ORIGIN,
    nodeEnv: 'development',
  });
  assert.deepEqual(okRes, {
    ok: true,
    redirectTo: `${PREVIEW_ORIGIN}/auth/callback`,
  });
  assert.deepEqual(calls, [
    { provider: 'google', redirectTo: `${PREVIEW_ORIGIN}/auth/callback` },
  ]);

  // Provider error returns clean error feedback without throwing
  const failClient: RiderGoogleOAuthClientLike = {
    auth: {
      async signInWithOAuth() {
        return { error: { message: 'OAuth provider temporarily unavailable' } };
      },
    },
  };
  const failRes = await startRiderGoogleOAuthWithClient(failClient, {
    rawAppUrl: PREVIEW_ORIGIN,
    nodeEnv: 'development',
  });
  assert.equal(failRes.ok, false);
});

test('Canonical Origin Wiring & Runtime Env: live server NEXT_PUBLIC_APP_URL resolves preview/prod origins, rejects missing/malformed origins safely, and flows through page -> RiderShell -> RiderAuthScreens', () => {
  const prevAppUrl = process.env.NEXT_PUBLIC_APP_URL;

  try {
    // 1. Live runtime NEXT_PUBLIC_APP_URL preview origin builds canonical /auth/callback
    process.env.NEXT_PUBLIC_APP_URL = PREVIEW_ORIGIN;
    assert.deepEqual(buildRiderOAuthCallbackUrl({ nodeEnv: 'development' }), {
      ok: true,
      redirectTo: `${PREVIEW_ORIGIN}/auth/callback`,
    });

    // 2. Updating runtime NEXT_PUBLIC_APP_URL to Vercel production immediately updates canonical origin
    process.env.NEXT_PUBLIC_APP_URL = VERCEL_PROD_ORIGIN;
    assert.deepEqual(buildRiderOAuthCallbackUrl({ nodeEnv: 'production' }), {
      ok: true,
      redirectTo: `${VERCEL_PROD_ORIGIN}/auth/callback`,
    });

    // 3. Missing or malformed runtime NEXT_PUBLIC_APP_URL returns the intended safe error
    for (const badValue of [
      undefined,
      '',
      'not-a-valid-url',
      'http://0.0.0.0:3000',
      'https://zogbem.vercel.app/unexpected-path',
    ]) {
      if (badValue === undefined) {
        delete process.env.NEXT_PUBLIC_APP_URL;
      } else {
        process.env.NEXT_PUBLIC_APP_URL = badValue;
      }
      assert.deepEqual(buildRiderOAuthCallbackUrl({ nodeEnv: 'production' }), {
        ok: false,
        error:
          'Google sign-in is temporarily unavailable because the application origin is not configured.',
      });
    }
  } finally {
    if (prevAppUrl === undefined) {
      delete process.env.NEXT_PUBLIC_APP_URL;
    } else {
      process.env.NEXT_PUBLIC_APP_URL = prevAppUrl;
    }
  }

  // 4. Verify complete configuredAppOrigin propagation from server page -> RiderShell -> RiderAuthScreens
  const riderPage = readProjectFile('src/app/rider/page.tsx');
  const riderShell = readProjectFile('src/components/shells/RiderShell.tsx');
  const riderAuth = readProjectFile('src/components/rider/RiderAuthScreens.tsx');
  const envConfig = readProjectFile('src/config/env.ts');

  assert.match(riderPage, /export const dynamic = 'force-dynamic'/);
  assert.match(riderPage, /const originValidation = getCanonicalAppOrigin\(\)/);
  assert.match(
    riderPage,
    /configuredAppOrigin:\s*originValidation\.ok\s*\?\s*originValidation\.origin\s*:\s*null/
  );

  // RiderShell forwards configuredAppOrigin into RiderAuthScreens
  const shellForwards =
    riderShell.match(
      /configuredAppOrigin=\{initialState\.configuredAppOrigin \?\? null\}/g
    ) ?? [];
  assert.equal(shellForwards.length, 2);

  // RiderAuthScreens passes server-provided configuredAppOrigin cleanly to buildRiderOAuthCallbackUrl
  assert.match(riderAuth, /configuredAppOrigin !== undefined/);
  assert.match(riderAuth, /buildRiderOAuthCallbackUrl\(/);

  // Server origin lookup reads runtime env dynamically (cannot be frozen by Next.js build-time inlining)
  assert.match(envConfig, /readServerRuntimeEnv\(/);
  assert.doesNotMatch(envConfig, /run\.app/);
  assert.doesNotMatch(riderPage, /run\.app/);
  assert.doesNotMatch(riderShell, /run\.app/);
});

test('Post-Google OAuth Access Control: returning approved rider reaches dashboard, first-time Google user enters onboarding, and pending/rejected/suspended riders stay restricted', async () => {
  // PKCE callback completes cleanly on canonical origin without mutating rider state
  const exchanged: string[] = [];
  const callbackRes = await handleAuthCallbackRequest(
    new Request('http://0.0.0.0:3000/auth/callback?code=google-pkce-code'),
    {
      createSupabaseClient: async () => ({
        auth: {
          async exchangeCodeForSession(code: string) {
            exchanged.push(code);
            return { error: null };
          },
        },
      }),
      rawAppUrl: VERCEL_PROD_ORIGIN,
      nodeEnv: 'production',
    }
  );
  assert.equal(callbackRes.status, 307);
  assert.deepEqual(exchanged, ['google-pkce-code']);
  assert.equal(
    callbackRes.headers.get('location'),
    `${VERCEL_PROD_ORIGIN}${FIXED_CALLBACK_DESTINATION}`
  );

  // 1. Returning approved & operationally verified rider -> approved_rider (dashboard access)
  assert.equal(
    deriveRiderPortalAccessState({
      isAuthenticated: true,
      isAnonymous: false,
      role: 'rider',
      accountStatus: 'active',
      approvalStatus: 'approved',
    }),
    'approved_rider'
  );
  assert.equal(
    hasCompletedOperationalVerification({
      approvalStatus: 'approved',
      verificationStatus: 'verified',
      legacyVerificationReviewRequired: false,
      contactVerifiedAt: '2026-04-01T10:00:00Z',
      identityVerifiedAt: '2026-04-01T10:05:00Z',
      eligibilityVerifiedAt: '2026-04-01T10:10:00Z',
    }),
    true
  );

  // 2. First-time Google user (authenticated non-anonymous, no profile) -> applicant_needs_completion (never auto-approved)
  assert.equal(
    deriveRiderPortalAccessState({
      isAuthenticated: true,
      isAnonymous: false,
      role: null,
      accountStatus: null,
      approvalStatus: null,
    }),
    'applicant_needs_completion'
  );

  // 3. Pending, rejected, and suspended riders remain restricted in rider_pending_review (zero operational access)
  for (const status of ['pending_approval', 'rejected', 'suspended'] as const) {
    assert.equal(
      deriveRiderPortalAccessState({
        isAuthenticated: true,
        isAnonymous: false,
        role: 'rider',
        accountStatus: 'active',
        approvalStatus: status,
      }),
      'rider_pending_review'
    );
    assert.equal(
      hasCompletedOperationalVerification({
        approvalStatus: status,
        verificationStatus: 'verified',
        legacyVerificationReviewRequired: false,
        contactVerifiedAt: '2026-04-01T10:00:00Z',
        identityVerifiedAt: '2026-04-01T10:05:00Z',
        eligibilityVerifiedAt: '2026-04-01T10:10:00Z',
      }),
      false
    );
  }

  // 4. Suspended/inactive account_status or customer/admin roles cannot access rider portal
  assert.equal(
    deriveRiderPortalAccessState({
      isAuthenticated: true,
      isAnonymous: false,
      role: 'rider',
      accountStatus: 'suspended',
      approvalStatus: 'approved',
    }),
    'incompatible_role'
  );
  for (const role of ['customer', 'admin'] as const) {
    assert.equal(
      deriveRiderPortalAccessState({
        isAuthenticated: true,
        isAnonymous: false,
        role,
        accountStatus: 'active',
        approvalStatus: null,
      }),
      'incompatible_role'
    );
  }
});

test('No Duplicate Rider Profiles or Auto-Merging: callback never provisions profiles/riders and existing locked applications cannot be duplicated', async () => {
  // Callback route & helper never write to profiles/riders or call admin account-merging APIs
  for (const relPath of [
    'src/app/auth/callback/route.ts',
    'src/lib/auth/callback.ts',
    'src/lib/auth/rider-oauth.ts',
  ]) {
    const content = readProjectFile(relPath);
    assert.doesNotMatch(
      content,
      /submit_rider_application|auth\.admin|linkIdentity|SUPABASE_SERVICE_ROLE_KEY/,
      `Unexpected profile creation, account linking, or admin usage in ${relPath}`
    );
    assert.doesNotMatch(
      content,
      /\.from\(\s*['"](?:profiles|riders)['"]\s*\)\s*\.\s*(?:insert|upsert|update)/,
      `Must not directly write to profiles/riders in ${relPath}`
    );
  }

  // Returning approved/pending rider cannot create a duplicate application via submit_rider_application
  const duplicateGuardClient: RiderRpcSupabaseLike = {
    auth: {
      async getUser() {
        return {
          data: {
            user: {
              id: 'existing-google-rider-1',
              email: 'rider@example.com',
              is_anonymous: false,
              email_confirmed_at: '2026-04-01T10:00:00Z',
            },
          },
          error: null,
        };
      },
    },
    async rpc() {
      return {
        data: null,
        error: {
          message: 'Cannot resubmit application when approval status is approved',
        },
      };
    },
  };

  const dupRes = await submitRiderApplicationWithClient(duplicateGuardClient, {
    fullName: 'Tunde Adebayo',
    phone: '08031234567',
    plateNumber: 'KW-412-AA',
    bikeModel: 'Bajaj Boxer 125',
    bikeColor: 'Red',
    pilotAreaCode: 'ilorin-central',
  });
  assert.equal(dupRes.ok, false);
  if (!dupRes.ok) {
    assert.equal(dupRes.status, 409);
    assert.equal(dupRes.code, 'application_locked');
  }
});

test('Customer Isolation: anonymous customer dashboard has zero Google sign-in or password recovery flows', () => {
  const customerFiles = [
    path.join(ROOT, 'src/components/shells/CustomerShell.tsx'),
    ...collectFiles(path.join(ROOT, 'src/components/customer')),
  ];

  for (const filePath of customerFiles) {
    const content = fs.readFileSync(filePath, 'utf8');
    assert.doesNotMatch(
      content,
      /signInWithOAuth|Continue with Google|forgot-password|reset-password|Forgot password\?/i,
      `Customer UI file ${filePath} must remain anonymous-only without Google sign-in or password recovery`
    );
  }
});
