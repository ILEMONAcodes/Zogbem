/**
 * AUTH CALLBACK CANONICAL ORIGIN REGRESSION TESTS
 *
 * Verifies that /auth/callback strictly uses the validated NEXT_PUBLIC_APP_URL
 * canonical origin rather than internal proxy request URLs (e.g. http://0.0.0.0:3000)
 * or unvalidated request headers (e.g. X-Forwarded-Host), preserves PKCE code exchange
 * and fixed `/rider?application=complete` redirects for success and error flows,
 * and remains compatible with production Vercel (`https://zogbem.vercel.app`).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { validateCanonicalAppOrigin } from '../src/config/env';
import {
  FIXED_CALLBACK_DESTINATION,
  handleAuthCallbackRequest,
  type AuthCallbackSupabaseLike,
} from '../src/lib/auth/callback';

const ROOT = process.cwd();
const PREVIEW_ORIGIN =
  'https://ais-dev-preview-example-123456.europe-west2.run.app';
const VERCEL_PROD_ORIGIN = 'https://zogbem.vercel.app';

function createMockSupabase(options?: {
  exchangeError?: unknown | null;
}): {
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
          return { error: options?.exchangeError ?? null };
        },
      },
    },
  };
}

test('Auth Callback Origin Validation: accepts valid HTTPS preview/Vercel origins and local dev loopback origins', () => {
  assert.deepEqual(
    validateCanonicalAppOrigin(PREVIEW_ORIGIN, { nodeEnv: 'development' }),
    { ok: true, origin: PREVIEW_ORIGIN }
  );

  // Trailing slash is normalized cleanly to canonical origin
  assert.deepEqual(
    validateCanonicalAppOrigin(`${VERCEL_PROD_ORIGIN}/`, {
      nodeEnv: 'production',
    }),
    { ok: true, origin: VERCEL_PROD_ORIGIN }
  );

  // Local HTTP loopback origins allowed strictly in local development
  for (const localOrigin of [
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://[::1]:3000',
  ]) {
    assert.deepEqual(
      validateCanonicalAppOrigin(localOrigin, { nodeEnv: 'development' }),
      { ok: true, origin: localOrigin }
    );
  }
});

test('Auth Callback Origin Validation: enforces HTTPS outside local dev and rejects malformed, bind-host, credentialed, or path-bearing URLs', () => {
  // Missing / placeholder
  assert.equal(validateCanonicalAppOrigin(undefined).ok, false);
  assert.equal(validateCanonicalAppOrigin('').ok, false);
  assert.equal(validateCanonicalAppOrigin('   ').ok, false);
  assert.equal(validateCanonicalAppOrigin('https://your-project-ref.supabase.co').ok, false);

  // Non-HTTPS non-local origins rejected in both dev and prod
  assert.deepEqual(
    validateCanonicalAppOrigin('http://zogbem.vercel.app', {
      nodeEnv: 'development',
    }),
    { ok: false, reason: 'https_required' }
  );
  assert.deepEqual(
    validateCanonicalAppOrigin('http://zogbem.vercel.app', {
      nodeEnv: 'production',
    }),
    { ok: false, reason: 'https_required' }
  );

  // Local HTTP and local HTTPS disallowed in production
  assert.deepEqual(
    validateCanonicalAppOrigin('http://localhost:3000', {
      nodeEnv: 'production',
    }),
    { ok: false, reason: 'https_required' }
  );
  assert.deepEqual(
    validateCanonicalAppOrigin('https://localhost:3000', {
      nodeEnv: 'production',
    }),
    { ok: false, reason: 'disallowed_host' }
  );

  // Internal bind addresses always rejected
  for (const bindOrigin of [
    'http://0.0.0.0:3000',
    'https://0.0.0.0:3000',
    'http://[::]:3000',
  ]) {
    assert.deepEqual(
      validateCanonicalAppOrigin(bindOrigin, { nodeEnv: 'development' }),
      { ok: false, reason: 'disallowed_host' }
    );
  }

  // Unexpected paths, queries, fragments, credentials, or malformed schemes
  for (const badPath of [
    'https://zogbem.vercel.app/rider',
    'https://zogbem.vercel.app//',
    'https://zogbem.vercel.app?next=/admin',
    'https://zogbem.vercel.app?',
    'https://zogbem.vercel.app#section',
  ]) {
    assert.deepEqual(
      validateCanonicalAppOrigin(badPath, { nodeEnv: 'production' }),
      { ok: false, reason: 'unexpected_path_or_query' }
    );
  }

  assert.deepEqual(
    validateCanonicalAppOrigin('https://user:pass@zogbem.vercel.app', {
      nodeEnv: 'production',
    }),
    { ok: false, reason: 'credentials_not_allowed' }
  );

  for (const malformed of [
    'not-a-url',
    'javascript:alert(1)',
    'ftp://zogbem.vercel.app',
    'https://zogbem.vercel.app\\@evil.example',
    'https://zogbem.vercel.app\r\nX-Injected: 1',
  ]) {
    assert.deepEqual(
      validateCanonicalAppOrigin(malformed, { nodeEnv: 'production' }),
      { ok: false, reason: 'malformed' }
    );
  }
});

test('Auth Callback: internal proxy request origin (http://0.0.0.0:3000) redirects to configured NEXT_PUBLIC_APP_URL on PKCE success and ignores query/header overrides', async () => {
  const { client, exchangedCodes } = createMockSupabase();

  // Simulate an internal proxy request with spoofed forwarding headers and open-redirect query params
  const req = new Request(
    'http://0.0.0.0:3000/auth/callback?code=pkce-code-123&next=https://evil.example/steal&redirect=/admin',
    {
      headers: {
        host: '0.0.0.0:3000',
        'x-forwarded-host': 'evil.example',
        'x-forwarded-proto': 'http',
      },
    }
  );

  const response = await handleAuthCallbackRequest(req, {
    createSupabaseClient: async () => client,
    rawAppUrl: PREVIEW_ORIGIN,
    nodeEnv: 'development',
  });

  assert.equal(response.status, 307);
  assert.deepEqual(exchangedCodes, ['pkce-code-123']);
  assert.equal(
    response.headers.get('location'),
    `${PREVIEW_ORIGIN}${FIXED_CALLBACK_DESTINATION}`
  );
});

test('Auth Callback: all error redirects use the validated canonical public origin instead of internal proxy origin', async () => {
  // 1. Provider returned error parameter -> verification_cancelled
  const cancelledRes = await handleAuthCallbackRequest(
    new Request('http://0.0.0.0:3000/auth/callback?error=access_denied'),
    {
      createSupabaseClient: async () => createMockSupabase().client,
      rawAppUrl: PREVIEW_ORIGIN,
      nodeEnv: 'development',
    }
  );
  assert.equal(cancelledRes.status, 307);
  assert.equal(
    cancelledRes.headers.get('location'),
    `${PREVIEW_ORIGIN}/rider?application=complete&auth_error=verification_cancelled`
  );

  // 2. Missing PKCE code -> missing_code
  const missingCodeRes = await handleAuthCallbackRequest(
    new Request('http://0.0.0.0:3000/auth/callback'),
    {
      createSupabaseClient: async () => createMockSupabase().client,
      rawAppUrl: PREVIEW_ORIGIN,
      nodeEnv: 'development',
    }
  );
  assert.equal(missingCodeRes.status, 307);
  assert.equal(
    missingCodeRes.headers.get('location'),
    `${PREVIEW_ORIGIN}/rider?application=complete&auth_error=missing_code`
  );

  // 3. Supabase server client unavailable -> service_unavailable
  const unavailableRes = await handleAuthCallbackRequest(
    new Request('http://0.0.0.0:3000/auth/callback?code=pkce-code-456'),
    {
      createSupabaseClient: async () => null,
      rawAppUrl: PREVIEW_ORIGIN,
      nodeEnv: 'development',
    }
  );
  assert.equal(unavailableRes.status, 307);
  assert.equal(
    unavailableRes.headers.get('location'),
    `${PREVIEW_ORIGIN}/rider?application=complete&auth_error=service_unavailable`
  );

  // 4. PKCE code exchange error -> exchange_failed
  const { client: failingClient, exchangedCodes } = createMockSupabase({
    exchangeError: new Error('invalid_grant'),
  });
  const exchangeFailedRes = await handleAuthCallbackRequest(
    new Request('http://0.0.0.0:3000/auth/callback?code=expired-code'),
    {
      createSupabaseClient: async () => failingClient,
      rawAppUrl: PREVIEW_ORIGIN,
      nodeEnv: 'development',
    }
  );
  assert.equal(exchangeFailedRes.status, 307);
  assert.deepEqual(exchangedCodes, ['expired-code']);
  assert.equal(
    exchangeFailedRes.headers.get('location'),
    `${PREVIEW_ORIGIN}/rider?application=complete&auth_error=exchange_failed`
  );
});

test('Auth Callback: preserves production Vercel compatibility with https://zogbem.vercel.app', async () => {
  const { client, exchangedCodes } = createMockSupabase();
  const req = new Request(
    'http://0.0.0.0:3000/auth/callback?code=vercel-pkce-code'
  );

  const response = await handleAuthCallbackRequest(req, {
    createSupabaseClient: async () => client,
    rawAppUrl: VERCEL_PROD_ORIGIN,
    nodeEnv: 'production',
  });

  assert.equal(response.status, 307);
  assert.deepEqual(exchangedCodes, ['vercel-pkce-code']);
  assert.equal(
    response.headers.get('location'),
    'https://zogbem.vercel.app/rider?application=complete'
  );
});

test('Auth Callback: fails closed (500) without calling exchangeCodeForSession or redirecting to internal origin when NEXT_PUBLIC_APP_URL is invalid', async () => {
  const { client, exchangedCodes } = createMockSupabase();

  for (const invalidAppUrl of [
    undefined,
    '',
    'http://0.0.0.0:3000',
    'http://zogbem.vercel.app',
    'https://zogbem.vercel.app/unexpected-path',
  ]) {
    const response = await handleAuthCallbackRequest(
      new Request('http://0.0.0.0:3000/auth/callback?code=should-not-exchange'),
      {
        createSupabaseClient: async () => client,
        rawAppUrl: invalidAppUrl,
        nodeEnv: 'production',
      }
    );

    assert.equal(response.status, 500);
    assert.equal(response.headers.get('location'), null);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const body = (await response.json()) as { code?: string };
    assert.equal(body.code, 'invalid_app_origin');
  }

  assert.equal(exchangedCodes.length, 0);
});

test('Auth Callback Static Guard: route and helper never trust url.origin, x-forwarded-host, or service_role', () => {
  for (const relPath of [
    'src/app/auth/callback/route.ts',
    'src/lib/auth/callback.ts',
  ]) {
    const rawContent = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
    const codeOnly = rawContent
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(
      codeOnly,
      /\b(?:url|incomingUrl|nextUrl|request\.nextUrl)\.origin\b/,
      `Must not derive redirect origin from incoming request URL in ${relPath}`
    );
    assert.doesNotMatch(
      codeOnly,
      /x-forwarded-host|x-forwarded-proto|request\.headers|headers\(\)/i,
      `Must not blindly trust forwarding headers in ${relPath}`
    );
    assert.doesNotMatch(
      codeOnly,
      /SUPABASE_SERVICE_ROLE_KEY|supabase\/admin|createSupabaseAdminClient/,
      `Forbidden service_role reference in ${relPath}`
    );
  }
});
