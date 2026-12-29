'use client';

import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { CUSTOMER_AUTH_COOKIE_NAME, getPublicSupabaseEnv } from '@/config/env';

export { CUSTOMER_AUTH_COOKIE_NAME };

let browserClient: SupabaseClient | null = null;
let customerBrowserClient: SupabaseClient | null = null;

/**
 * Browser-safe Supabase client using ONLY NEXT_PUBLIC_SUPABASE_URL and
 * NEXT_PUBLIC_SUPABASE_ANON_KEY. Protected by PostgreSQL Row Level Security.
 */
export function getSupabaseBrowserClient(): SupabaseClient | null {
  const env = getPublicSupabaseEnv();
  if (!env.isConfigured) {
    return null;
  }

  if (!browserClient) {
    const isHttps =
      typeof window !== 'undefined' && window.location.protocol === 'https:';
    browserClient = createBrowserClient(env.url, env.anonKey, {
      cookieOptions: isHttps
        ? {
            sameSite: 'none',
            secure: true,
          }
        : undefined,
    });
  }
  return browserClient;
}

/**
 * Browser-safe Supabase client bound to the isolated customer session cookie
 * (`sb-zogbem-customer-auth-token`) so customer Realtime subscriptions never
 * collide with Admin or Rider sessions in the same browser.
 */
export function getSupabaseCustomerBrowserClient(): SupabaseClient | null {
  const env = getPublicSupabaseEnv();
  if (!env.isConfigured) {
    return null;
  }

  if (!customerBrowserClient) {
    const isHttps =
      typeof window !== 'undefined' && window.location.protocol === 'https:';
    customerBrowserClient = createBrowserClient(env.url, env.anonKey, {
      cookieOptions: isHttps
        ? {
            name: CUSTOMER_AUTH_COOKIE_NAME,
            sameSite: 'none',
            secure: true,
          }
        : {
            name: CUSTOMER_AUTH_COOKIE_NAME,
          },
    });
  }
  return customerBrowserClient;
}
