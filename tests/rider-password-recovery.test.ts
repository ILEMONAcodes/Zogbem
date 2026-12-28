/**
 * RIDER FORGOT PASSWORD & RESET PASSWORD REGRESSION TESTS
 *
 * Verifies rider-only password recovery entry points, absence from anonymous customer UI,
 * email validation, non-enumerating generic success responses, canonical recovery redirects,
 * /auth/callback ordinary vs recovery handling, recovery session validation, password policy
 * & update behavior, and preservation of rider approval and customer isolation.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  GENERIC_RECOVERY_SUCCESS_MESSAGE,
  PASSWORD_RECOVERY_FLOW_PARAM,
  PASSWORD_RECOVERY_FLOW_VALUE,
  RIDER_FORGOT_PASSWORD_PATH,
  RIDER_PASSWORD_MAX_LENGTH,
  RIDER_PASSWORD_MIN_LENGTH,
  RIDER_RECOVERY_COOKIE_NAME,
  RIDER_RESET_PASSWORD_PATH,
  buildRiderPasswordRecoveryRedirectUrl,
  evaluateRiderRecoverySession,
  requestRiderPasswordResetWithClient,
  updateRiderPasswordWithClient,
  validateRiderNewPassword,
  validateRiderRecoveryEmail,
  type RiderPasswordResetClientLike,
  type RiderPasswordUpdateClientLike,
} from '../src/lib/auth/rider-password-recovery';
import {
  FIXED_CALLBACK_DESTINATION,
  RIDER_RECOVERY_CALLBACK_DESTINATION,
  handleAuthCallbackRequest,
  resolveAuthCallbackFlow,
  type AuthCallbackSupabaseLike,
} from '../src/lib/auth/callback';
import { deriveRiderPortalAccessState } from '../src/lib/rider/application';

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

function createMockCallbackSupabase(exchangeError: unknown | null = null): {
  client: AuthCallbackSupabaseLike;
  exchangedCodes: string[];
} {
  const exchangedCodes: string[] = [];
  return {
    exchangedCodes,
    client: {
      auth: {
        async exchangeCodeForSession(code: string) {
          exchangedCodes.push(code);
          return { error: exchangeError };
        },
      },
    },
  };
}

test('Rider Password Recovery UI: Forgot password? link appears on Rider R04 sign-in and NEVER in anonymous customer UI', () => {
  const riderAuth = readProjectFile('src/components/rider/RiderAuthScreens.tsx');
  const r04Start = riderAuth.indexOf("if (screen === 'R04'");
  const step2Start = riderAuth.indexOf('if (isAuthenticatedApplicant)');
  assert.ok(r04Start > 0 && step2Start > r04Start);

  const r04Section = riderAuth.slice(r04Start, step2Start);
  assert.match(r04Section, /Forgot password\?/);
  assert.match(
    r04Section,
    /RIDER_FORGOT_PASSWORD_PATH|\/rider\/forgot-password/
  );
  assert.equal(RIDER_FORGOT_PASSWORD_PATH, '/rider/forgot-password');
  assert.equal(RIDER_RESET_PASSWORD_PATH, '/rider/reset-password');

  // Verify forgot/reset pages exist and Google-only user guidance is present
  assert.ok(
    fs.existsSync(path.join(ROOT, 'src/app/rider/forgot-password/page.tsx'))
  );
  assert.ok(
    fs.existsSync(path.join(ROOT, 'src/app/rider/reset-password/page.tsx'))
  );
  const forgotForm = readProjectFile(
    'src/components/rider/RiderForgotPasswordForm.tsx'
  );
  assert.match(forgotForm, /Google/i);

  // Anonymous customer dashboard and customer components must have ZERO password recovery links
  const customerFiles = [
    path.join(ROOT, 'src/components/shells/CustomerShell.tsx'),
    ...collectFiles(path.join(ROOT, 'src/components/customer')),
  ];
  for (const filePath of customerFiles) {
    const content = fs.readFileSync(filePath, 'utf8');
    assert.doesNotMatch(
      content,
      /forgot-password|reset-password|Forgot password\?/i,
      `Customer UI file ${filePath} must not expose rider password recovery links`
    );
  }
});

test('Rider Password Recovery Email Validation & Redirect Construction: validates email and builds canonical /auth/callback?flow=rider_recovery URL', () => {
  assert.deepEqual(validateRiderRecoveryEmail('  Rider.Test@Example.COM '), {
    ok: true,
    email: 'rider.test@example.com',
  });

  for (const invalid of ['', '   ', 'not-an-email', 'rider@', '@example.com']) {
    assert.equal(validateRiderRecoveryEmail(invalid).ok, false);
  }

  // Canonical redirect uses validated NEXT_PUBLIC_APP_URL and fixed recovery marker
  assert.deepEqual(
    buildRiderPasswordRecoveryRedirectUrl({
      rawAppUrl: PREVIEW_ORIGIN,
      nodeEnv: 'development',
    }),
    {
      ok: true,
      redirectTo: `${PREVIEW_ORIGIN}/auth/callback?${PASSWORD_RECOVERY_FLOW_PARAM}=${PASSWORD_RECOVERY_FLOW_VALUE}`,
    }
  );
  assert.deepEqual(
    buildRiderPasswordRecoveryRedirectUrl({
      rawAppUrl: VERCEL_PROD_ORIGIN,
      nodeEnv: 'production',
    }),
    {
      ok: true,
      redirectTo: `${VERCEL_PROD_ORIGIN}/auth/callback?flow=rider_recovery`,
    }
  );

  // Rejects internal proxy origins, non-HTTPS prod origins, and path-bearing origins
  for (const badOrigin of [
    undefined,
    'http://0.0.0.0:3000',
    'http://zogbem.vercel.app',
    'https://zogbem.vercel.app/unexpected',
  ]) {
    assert.equal(
      buildRiderPasswordRecoveryRedirectUrl({
        rawAppUrl: badOrigin,
        nodeEnv: 'production',
      }).ok,
      false
    );
  }
});

test('Rider Password Recovery Request: returns generic non-enumerating success regardless of account existence and handles rate limits/outages safely', async () => {
  const calls: Array<{ email: string; redirectTo?: string }> = [];
  const successClient: RiderPasswordResetClientLike = {
    auth: {
      async resetPasswordForEmail(email, options) {
        calls.push({ email, redirectTo: options?.redirectTo });
        return { error: null };
      },
    },
  };

  // Registered account -> generic success with canonical callback redirect
  const registeredRes = await requestRiderPasswordResetWithClient(
    successClient,
    'rider@example.com',
    { rawAppUrl: PREVIEW_ORIGIN, nodeEnv: 'development' }
  );
  assert.deepEqual(registeredRes, {
    ok: true,
    message: GENERIC_RECOVERY_SUCCESS_MESSAGE,
  });
  assert.deepEqual(calls, [
    {
      email: 'rider@example.com',
      redirectTo: `${PREVIEW_ORIGIN}/auth/callback?flow=rider_recovery`,
    },
  ]);

  // Unknown/unregistered account returning a 400/404-like provider error -> IDENTICAL generic success
  const unknownAccountClient: RiderPasswordResetClientLike = {
    auth: {
      async resetPasswordForEmail() {
        return { error: { message: 'User not found', status: 400 } };
      },
    },
  };
  const unknownRes = await requestRiderPasswordResetWithClient(
    unknownAccountClient,
    'nobody@example.com',
    { rawAppUrl: PREVIEW_ORIGIN, nodeEnv: 'development' }
  );
  assert.deepEqual(unknownRes, {
    ok: true,
    message: GENERIC_RECOVERY_SUCCESS_MESSAGE,
  });

  // Invalid email fails validation before touching Supabase
  const invalidEmailRes = await requestRiderPasswordResetWithClient(
    successClient,
    'bad-email',
    { rawAppUrl: PREVIEW_ORIGIN, nodeEnv: 'development' }
  );
  assert.equal(invalidEmailRes.ok, false);
  if (!invalidEmailRes.ok) {
    assert.equal(invalidEmailRes.code, 'invalid_email');
  }

  // Rate limit & 5xx errors return safe, non-enumerating errors
  const rateLimitedClient: RiderPasswordResetClientLike = {
    auth: {
      async resetPasswordForEmail() {
        return { error: { message: 'For security purposes...', status: 429 } };
      },
    },
  };
  const rateRes = await requestRiderPasswordResetWithClient(
    rateLimitedClient,
    'rider@example.com',
    { rawAppUrl: PREVIEW_ORIGIN, nodeEnv: 'development' }
  );
  assert.equal(rateRes.ok, false);
  if (!rateRes.ok) {
    assert.equal(rateRes.code, 'rate_limited');
  }

  const outageClient: RiderPasswordResetClientLike = {
    auth: {
      async resetPasswordForEmail() {
        return { error: { name: 'AuthRetryableFetchError', status: 503 } };
      },
    },
  };
  const outageRes = await requestRiderPasswordResetWithClient(
    outageClient,
    'rider@example.com',
    { rawAppUrl: PREVIEW_ORIGIN, nodeEnv: 'development' }
  );
  assert.equal(outageRes.ok, false);
  if (!outageRes.ok) {
    assert.equal(outageRes.code, 'service_unavailable');
  }
});

test('Auth Callback Integration: handles ordinary rider auth and explicit rider_recovery flow distinctly using canonical NEXT_PUBLIC_APP_URL', async () => {
  assert.equal(
    resolveAuthCallbackFlow(new URLSearchParams('flow=rider_recovery')),
    'rider_recovery'
  );
  assert.equal(
    resolveAuthCallbackFlow(new URLSearchParams('flow=arbitrary_value')),
    'default'
  );
  assert.equal(
    resolveAuthCallbackFlow(new URLSearchParams('next=/admin&returnTo=https://evil.example')),
    'default'
  );

  // 1. Recovery callback success -> redirects to /rider/reset-password on canonical origin & sets HttpOnly recovery cookie
  const recoveryMock = createMockCallbackSupabase();
  const recoveryReq = new Request(
    'http://0.0.0.0:3000/auth/callback?flow=rider_recovery&code=rec-code-1&next=https://evil.example&returnTo=/admin',
    {
      headers: {
        'x-forwarded-host': 'evil.example',
        'x-forwarded-proto': 'http',
      },
    }
  );
  const recoveryRes = await handleAuthCallbackRequest(recoveryReq, {
    createSupabaseClient: async () => recoveryMock.client,
    rawAppUrl: PREVIEW_ORIGIN,
    nodeEnv: 'development',
  });
  assert.equal(recoveryRes.status, 307);
  assert.deepEqual(recoveryMock.exchangedCodes, ['rec-code-1']);
  assert.equal(
    recoveryRes.headers.get('location'),
    `${PREVIEW_ORIGIN}${RIDER_RECOVERY_CALLBACK_DESTINATION}`
  );
  const recoveryCookie = recoveryRes.cookies.get(RIDER_RECOVERY_COOKIE_NAME);
  assert.equal(recoveryCookie?.value, '1');

  // 2. Recovery callback expired/invalid code -> redirects to /rider/reset-password?auth_error=exchange_failed & clears cookie
  const failedRecoveryMock = createMockCallbackSupabase(new Error('expired_code'));
  const failedRecoveryRes = await handleAuthCallbackRequest(
    new Request('http://0.0.0.0:3000/auth/callback?flow=rider_recovery&code=bad-code'),
    {
      createSupabaseClient: async () => failedRecoveryMock.client,
      rawAppUrl: VERCEL_PROD_ORIGIN,
      nodeEnv: 'production',
    }
  );
  assert.equal(failedRecoveryRes.status, 307);
  assert.equal(
    failedRecoveryRes.headers.get('location'),
    `${VERCEL_PROD_ORIGIN}/rider/reset-password?auth_error=exchange_failed`
  );
  assert.equal(
    failedRecoveryRes.cookies.get(RIDER_RECOVERY_COOKIE_NAME)?.value,
    ''
  );

  // 3. Ordinary OAuth / registration callback -> preserved on /rider?application=complete without setting recovery cookie
  const normalMock = createMockCallbackSupabase();
  const normalRes = await handleAuthCallbackRequest(
    new Request('http://0.0.0.0:3000/auth/callback?code=oauth-code-1&next=/rider/reset-password'),
    {
      createSupabaseClient: async () => normalMock.client,
      rawAppUrl: VERCEL_PROD_ORIGIN,
      nodeEnv: 'production',
    }
  );
  assert.equal(normalRes.status, 307);
  assert.deepEqual(normalMock.exchangedCodes, ['oauth-code-1']);
  assert.equal(
    normalRes.headers.get('location'),
    `${VERCEL_PROD_ORIGIN}${FIXED_CALLBACK_DESTINATION}`
  );
  assert.equal(normalRes.cookies.get(RIDER_RECOVERY_COOKIE_NAME), undefined);
});

test('Reset Password Session Gate: blocks missing, expired, callback-error, anonymous, and non-rider sessions while permitting verified rider recovery', () => {
  // Valid rider recovery session
  assert.deepEqual(
    evaluateRiderRecoverySession({
      dbConfigured: true,
      authCallbackError: null,
      hasRecoveryCookie: true,
      hasAuthenticatedUser: true,
      isAnonymous: false,
      profileRole: 'rider',
      isGoogleOnlyAccount: false,
    }),
    { status: 'ready', isGoogleOnlyHint: false }
  );

  // Valid profile-less applicant recovery session with Google-only hint
  assert.deepEqual(
    evaluateRiderRecoverySession({
      dbConfigured: true,
      authCallbackError: null,
      hasRecoveryCookie: true,
      hasAuthenticatedUser: true,
      isAnonymous: false,
      profileRole: null,
      isGoogleOnlyAccount: true,
    }),
    { status: 'ready', isGoogleOnlyHint: true }
  );

  // Expired/invalid callback error
  const expiredState = evaluateRiderRecoverySession({
    dbConfigured: true,
    authCallbackError: 'exchange_failed',
    hasRecoveryCookie: false,
    hasAuthenticatedUser: false,
    isAnonymous: false,
    profileRole: null,
  });
  assert.equal(expiredState.status, 'invalid');
  if (expiredState.status === 'invalid') {
    assert.equal(expiredState.reason, 'callback_error');
  }

  // Missing recovery cookie (e.g. direct navigation while signed in normally)
  const missingCookieState = evaluateRiderRecoverySession({
    dbConfigured: true,
    authCallbackError: null,
    hasRecoveryCookie: false,
    hasAuthenticatedUser: true,
    isAnonymous: false,
    profileRole: 'rider',
  });
  assert.equal(missingCookieState.status, 'invalid');
  if (missingCookieState.status === 'invalid') {
    assert.equal(missingCookieState.reason, 'missing_session');
  }

  // Anonymous customer session blocked
  const anonState = evaluateRiderRecoverySession({
    dbConfigured: true,
    authCallbackError: null,
    hasRecoveryCookie: true,
    hasAuthenticatedUser: true,
    isAnonymous: true,
    profileRole: 'customer',
  });
  assert.equal(anonState.status, 'invalid');
  if (anonState.status === 'invalid') {
    assert.equal(anonState.reason, 'missing_session');
  }

  // Non-rider accounts (customer/admin) blocked
  for (const role of ['customer', 'admin'] as const) {
    const blocked = evaluateRiderRecoverySession({
      dbConfigured: true,
      authCallbackError: null,
      hasRecoveryCookie: true,
      hasAuthenticatedUser: true,
      isAnonymous: false,
      profileRole: role,
    });
    assert.equal(blocked.status, 'invalid');
    if (blocked.status === 'invalid') {
      assert.equal(blocked.reason, 'non_rider_account');
    }
  }
});

test('Reset Password Policy & Update: enforces existing 8-128 policy, rejects mismatches, and handles updateUser success/failure cleanly', async () => {
  assert.equal(RIDER_PASSWORD_MIN_LENGTH, 8);
  assert.equal(RIDER_PASSWORD_MAX_LENGTH, 128);

  // Too short / too long / mismatch
  assert.equal(validateRiderNewPassword('short7!', 'short7!').ok, false);
  assert.equal(
    validateRiderNewPassword('a'.repeat(129), 'a'.repeat(129)).ok,
    false
  );
  assert.equal(validateRiderNewPassword('ValidPass123!', 'Different123!').ok, false);
  assert.deepEqual(validateRiderNewPassword('ValidPass123!', 'ValidPass123!'), {
    ok: true,
  });

  // Successful updateUser
  let receivedPassword: string | null = null;
  const okClient: RiderPasswordUpdateClientLike = {
    auth: {
      async updateUser({ password }) {
        receivedPassword = password;
        return { data: { user: { id: 'rider-1' } }, error: null };
      },
    },
  };
  const okRes = await updateRiderPasswordWithClient(
    okClient,
    'StrongRiderPass9!',
    'StrongRiderPass9!'
  );
  assert.equal(okRes.ok, true);
  assert.equal(receivedPassword, 'StrongRiderPass9!');

  // Mismatch never invokes updateUser
  let calledOnMismatch = false;
  const mismatchRes = await updateRiderPasswordWithClient(
    {
      auth: {
        async updateUser() {
          calledOnMismatch = true;
          return { error: null };
        },
      },
    },
    'StrongRiderPass9!',
    'MismatchPass9!'
  );
  assert.equal(mismatchRes.ok, false);
  assert.equal(calledOnMismatch, false);

  // Expired recovery session during updateUser
  const expiredRes = await updateRiderPasswordWithClient(
    {
      auth: {
        async updateUser() {
          return { error: { message: 'Auth session missing!', status: 401 } };
        },
      },
    },
    'StrongRiderPass9!',
    'StrongRiderPass9!'
  );
  assert.equal(expiredRes.ok, false);
  if (!expiredRes.ok) {
    assert.equal(expiredRes.code, 'session_expired');
  }

  // Same-password provider rejection
  const samePassRes = await updateRiderPasswordWithClient(
    {
      auth: {
        async updateUser() {
          return {
            error: {
              message: 'New password should be different from the old password.',
              status: 422,
            },
          };
        },
      },
    },
    'StrongRiderPass9!',
    'StrongRiderPass9!'
  );
  assert.equal(samePassRes.ok, false);
  if (!samePassRes.ok) {
    assert.equal(samePassRes.code, 'update_failed');
  }
});

test('Isolation & Governance Safeguards: recovery flow never alters rider approval/DB tables, never logs credentials, and preserves existing rider approval states', () => {
  const recoveryFiles = [
    'src/lib/auth/rider-password-recovery.ts',
    'src/app/rider/forgot-password/page.tsx',
    'src/app/rider/reset-password/page.tsx',
    'src/components/rider/RiderForgotPasswordForm.tsx',
    'src/components/rider/RiderResetPasswordForm.tsx',
  ];

  for (const relPath of recoveryFiles) {
    const content = readProjectFile(relPath);
    assert.doesNotMatch(
      content,
      /SUPABASE_SERVICE_ROLE_KEY|supabase\/admin|createSupabaseAdminClient|auth\.admin\./,
      `Forbidden service_role/admin usage in ${relPath}`
    );
    assert.doesNotMatch(
      content,
      /\.from\(\s*['"](?:profiles|riders)['"]\s*\)\s*\.\s*(?:insert|upsert|update|delete)/,
      `Recovery flow must never mutate profiles/riders in ${relPath}`
    );
    assert.doesNotMatch(
      content,
      /console\.(?:log|info|warn|error|debug)/,
      `Recovery flow must never log credentials/tokens in ${relPath}`
    );
    assert.doesNotMatch(
      content,
      /href\s*=\s*["']\/admin/,
      `Forbidden /admin link in ${relPath}`
    );
  }

  // Existing rider approval state machine remains completely unchanged
  assert.equal(
    deriveRiderPortalAccessState({
      isAuthenticated: true,
      isAnonymous: false,
      role: 'rider',
      accountStatus: 'active',
      approvalStatus: 'pending_approval',
    }),
    'rider_pending_review'
  );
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
});
