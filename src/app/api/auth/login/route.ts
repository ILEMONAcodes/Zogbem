import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { verifyMutationOrigin } from '@/lib/auth/csrf';
import type { ProfileRecord } from '@/types/database';

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(8).max(128),
  portal: z.enum(['rider', 'admin']),
});

export async function POST(request: NextRequest) {
  if (!verifyMutationOrigin(request)) {
    return NextResponse.json(
      { error: 'Invalid request origin.' },
      { status: 403 }
    );
  }

  let body: z.infer<typeof loginSchema>;
  try {
    const parsed = loginSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Please provide a valid email address and password (min 8 characters).' },
        { status: 400 }
      );
    }
    body = parsed.data;
  } catch {
    return NextResponse.json(
      { error: 'Malformed JSON body.' },
      { status: 400 }
    );
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      {
        error: 'Authentication service is not configured in this environment.',
        dbConfigured: false,
      },
      { status: 503 }
    );
  }

  const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
    email: body.email,
    password: body.password,
  });

  if (authError || !authData.user) {
    return NextResponse.json(
      { error: 'Invalid credentials.' },
      { status: 401 }
    );
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, role, account_status, full_name')
    .eq('id', authData.user.id)
    .maybeSingle<Pick<ProfileRecord, 'id' | 'role' | 'account_status' | 'full_name'>>();

  if (profileError || !profile) {
    await supabase.auth.signOut();
    return NextResponse.json(
      { error: 'Account profile is not provisioned for this portal.' },
      { status: 403 }
    );
  }

  if (profile.account_status !== 'active' || profile.role !== body.portal) {
    await supabase.auth.signOut();
    return NextResponse.json(
      { error: 'Access denied for this portal.' },
      { status: 403 }
    );
  }

  return NextResponse.json({
    authenticated: true,
    profile: {
      id: profile.id,
      role: profile.role,
      fullName: profile.full_name,
    },
  });
}
