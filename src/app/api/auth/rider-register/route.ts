import crypto from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { getSupabaseServiceRoleClient } from '@/lib/supabase/admin';
import { verifyMutationOrigin } from '@/lib/auth/csrf';
import { validateInvitationForRedemption } from '@/lib/auth/access-control';
import type { InvitationRecord } from '@/types/database';

const riderRegisterSchema = z.object({
  invitationCode: z.string().trim().min(6).max(128),
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(25),
  email: z.string().trim().email(),
  password: z.string().min(8).max(128),
});

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value.trim(), 'utf8').digest('hex');
}

export async function POST(request: NextRequest) {
  if (!verifyMutationOrigin(request)) {
    return NextResponse.json(
      { error: 'Invalid request origin.' },
      { status: 403 }
    );
  }

  let body: z.infer<typeof riderRegisterSchema>;
  try {
    const parsed = riderRegisterSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Please complete all required rider onboarding fields.' },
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

  const supabaseAdmin = getSupabaseServiceRoleClient();
  if (!supabaseAdmin) {
    return NextResponse.json(
      {
        error:
          'Supabase server credentials are not configured. Rider invitation verification requires database connectivity.',
        dbConfigured: false,
      },
      { status: 503 }
    );
  }

  const tokenHash = sha256Hex(body.invitationCode);
  const { data: invitation, error: invError } = await supabaseAdmin
    .from('invitations')
    .select('*')
    .eq('token_hash', tokenHash)
    .maybeSingle<InvitationRecord>();

  if (invError) {
    return NextResponse.json(
      { error: 'Unable to validate invitation right now.' },
      { status: 500 }
    );
  }

  const decision = validateInvitationForRedemption(
    invitation
      ? {
          status: invitation.status,
          expiresAt: invitation.expires_at,
          redeemedByUserId: invitation.redeemed_by_user_id,
        }
      : null
  );

  if (!decision.allowed || !invitation) {
    return NextResponse.json(
      { error: decision.reason },
      { status: 403 }
    );
  }

  const { data: createdAuth, error: createUserError } =
    await supabaseAdmin.auth.admin.createUser({
      email: body.email,
      password: body.password,
      email_confirm: false,
      user_metadata: {
        full_name: body.fullName,
      },
    });

  if (createUserError || !createdAuth.user) {
    return NextResponse.json(
      { error: 'Could not create rider account. Verify email uniqueness and try again.' },
      { status: 400 }
    );
  }

  const userId = createdAuth.user.id;

  const { error: profileError } = await supabaseAdmin.from('profiles').insert({
    id: userId,
    role: 'rider',
    account_status: 'active',
    full_name: body.fullName,
    phone: body.phone,
  });

  if (profileError) {
    await supabaseAdmin.auth.admin.deleteUser(userId);
    return NextResponse.json(
      { error: 'Failed to provision rider profile.' },
      { status: 500 }
    );
  }

  const { error: riderError } = await supabaseAdmin.from('riders').insert({
    profile_id: userId,
    invitation_id: invitation.id,
    approval_status: 'pending_approval',
    pilot_area_code: invitation.pilot_area_code,
    vehicle_type: 'okada',
    is_online: false,
  });

  if (riderError) {
    await supabaseAdmin.auth.admin.deleteUser(userId);
    return NextResponse.json(
      { error: 'Failed to register rider approval record.' },
      { status: 500 }
    );
  }

  await supabaseAdmin
    .from('invitations')
    .update({
      status: 'redeemed',
      redeemed_by_user_id: userId,
      redeemed_at: new Date().toISOString(),
    })
    .eq('id', invitation.id)
    .eq('status', 'pending');

  return NextResponse.json(
    {
      registered: true,
      approvalStatus: 'pending_approval',
      message:
        'Invitation redeemed. Your rider account has been created and is awaiting administrator approval.',
    },
    { status: 201 }
  );
}
