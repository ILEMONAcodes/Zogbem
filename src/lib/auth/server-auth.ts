import { createSupabaseServerClient } from '@/lib/supabase/server';
import type {
  AccountStatus,
  AppRole,
  ProfileRecord,
  RiderApprovalStatus,
  RiderRecord,
} from '@/types/database';
import {
  type AuthActor,
  isActiveAdminActor,
  isApprovedRiderActor,
} from '@/lib/auth/access-control';

export interface ServerAuthContext {
  dbConfigured: boolean;
  isAuthenticated: boolean;
  isAnonymous: boolean;
  userId: string | null;
  email: string | null;
  profile: ProfileRecord | null;
  rider: RiderRecord | null;
  actor: AuthActor | null;
}

/**
 * Independently verifies the caller's Supabase Auth session on the server using
 * `supabase.auth.getUser()` (never trusting client state or unverified session claims)
 * and loads authoritative role/approval records from PostgreSQL.
 */
export async function getServerAuthContext(): Promise<ServerAuthContext> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return {
      dbConfigured: false,
      isAuthenticated: false,
      isAnonymous: false,
      userId: null,
      email: null,
      profile: null,
      rider: null,
      actor: null,
    };
  }

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return {
      dbConfigured: true,
      isAuthenticated: false,
      isAnonymous: false,
      userId: null,
      email: null,
      profile: null,
      rider: null,
      actor: null,
    };
  }

  const isAnonymous = Boolean(user.is_anonymous);

  const { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle<ProfileRecord>();

  if (!profile) {
    return {
      dbConfigured: true,
      isAuthenticated: true,
      isAnonymous,
      userId: user.id,
      email: user.email ?? null,
      profile: null,
      rider: null,
      actor: null,
    };
  }

  let rider: RiderRecord | null = null;
  if (!isAnonymous && profile.role === 'rider') {
    const { data: riderRow } = await supabase
      .from('riders')
      .select('*')
      .eq('profile_id', user.id)
      .maybeSingle<RiderRecord>();
    rider = riderRow ?? null;
  }

  const actor: AuthActor = {
    role: profile.role as AppRole,
    accountStatus: profile.account_status as AccountStatus,
    userId: profile.id,
    isAnonymous,
    riderApprovalStatus: (rider?.approval_status ?? null) as RiderApprovalStatus | null,
  };

  return {
    dbConfigured: true,
    isAuthenticated: true,
    isAnonymous,
    userId: user.id,
    email: user.email ?? null,
    profile,
    rider,
    actor,
  };
}

export async function requireAdminSession(): Promise<
  | { ok: true; context: ServerAuthContext }
  | { ok: false; status: 401 | 403 | 503; message: string }
> {
  const context = await getServerAuthContext();
  if (!context.dbConfigured) {
    return {
      ok: false,
      status: 503,
      message: 'Authentication service is not configured in this environment.',
    };
  }
  if (!context.isAuthenticated || !context.profile) {
    return {
      ok: false,
      status: 401,
      message: 'Administrator authentication is required.',
    };
  }
  if (context.isAnonymous || !isActiveAdminActor(context.actor)) {
    return {
      ok: false,
      status: 403,
      message: 'Forbidden: active administrator role is required.',
    };
  }
  return { ok: true, context };
}

export async function requireRiderSession(options?: {
  requireApproved?: boolean;
}): Promise<
  | { ok: true; context: ServerAuthContext }
  | { ok: false; status: 401 | 403 | 503; message: string }
> {
  const context = await getServerAuthContext();
  if (!context.dbConfigured) {
    return {
      ok: false,
      status: 503,
      message: 'Authentication service is not configured in this environment.',
    };
  }
  if (!context.isAuthenticated || !context.profile) {
    return {
      ok: false,
      status: 401,
      message: 'Rider authentication is required.',
    };
  }
  if (
    context.isAnonymous ||
    context.profile.role !== 'rider' ||
    context.profile.account_status !== 'active'
  ) {
    return {
      ok: false,
      status: 403,
      message: 'Forbidden: active rider account is required.',
    };
  }
  if (options?.requireApproved && !isApprovedRiderActor(context.actor)) {
    return {
      ok: false,
      status: 403,
      message: 'Forbidden: rider account is pending administrator approval.',
    };
  }
  return { ok: true, context };
}
