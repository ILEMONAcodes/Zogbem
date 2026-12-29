import { createServerClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cookies, headers } from 'next/headers';
import {
  CUSTOMER_AUTH_COOKIE_NAME,
  getCanonicalAppOrigin,
  getPublicSupabaseEnv,
} from '@/config/env';

export { CUSTOMER_AUTH_COOKIE_NAME };

async function buildSupabaseServerClient(
  cookieName?: string
): Promise<SupabaseClient | null> {
  const env = getPublicSupabaseEnv();
  if (!env.isConfigured) {
    return null;
  }

  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
  const forwardedProto = headerStore.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const originHeader = headerStore.get('origin') ?? '';
  const canonicalOrigin = getCanonicalAppOrigin();
  const isHttps =
    forwardedProto === 'https' ||
    originHeader.startsWith('https://') ||
    (canonicalOrigin.ok && canonicalOrigin.origin.startsWith('https://'));

  return createServerClient(env.url, env.anonKey, {
    cookieOptions: cookieName ? { name: cookieName } : undefined,
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(
              name,
              value,
              isHttps
                ? {
                    ...options,
                    sameSite: 'none',
                    secure: true,
                  }
                : options
            );
          });
        } catch {
          // Called from a Server Component where setting cookies is disallowed;
          // Next.js middleware refreshes session cookies instead.
        }
      },
    },
  });
}

/**
 * Server-side Supabase client bound to the incoming request's default auth cookies
 * (used by Admin and Rider sessions). Uses the public anon key so all queries run
 * under the authenticated user's RLS context.
 */
export async function createSupabaseServerClient(): Promise<SupabaseClient | null> {
  return buildSupabaseServerClient();
}

/**
 * Server-side Supabase client bound exclusively to the isolated customer session
 * cookie (`sb-zogbem-customer-auth-token`), keeping customer guest sessions
 * independent from Admin and Rider sessions open in the same browser.
 */
export async function createSupabaseCustomerServerClient(): Promise<SupabaseClient | null> {
  return buildSupabaseServerClient(CUSTOMER_AUTH_COOKIE_NAME);
}
