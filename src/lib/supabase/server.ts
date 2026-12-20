import { createServerClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { getPublicSupabaseEnv } from '@/config/env';

/**
 * Server-side Supabase client bound to the incoming request's auth cookies.
 * Uses the public anon key so all queries run under the authenticated user's RLS context.
 */
export async function createSupabaseServerClient(): Promise<SupabaseClient | null> {
  const env = getPublicSupabaseEnv();
  if (!env.isConfigured) {
    return null;
  }

  const cookieStore = await cookies();

  return createServerClient(env.url, env.anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Called from a Server Component where setting cookies is disallowed;
          // Next.js middleware refreshes session cookies instead.
        }
      },
    },
  });
}
