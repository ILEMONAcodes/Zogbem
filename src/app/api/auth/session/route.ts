import { NextResponse } from 'next/server';
import { getServerAuthContext } from '@/lib/auth/server-auth';

export async function GET() {
  try {
    const context = await getServerAuthContext();
    if (!context.dbConfigured) {
      return NextResponse.json(
        {
          authenticated: false,
          dbConfigured: false,
          profile: null,
          rider: null,
        },
        { status: 503 }
      );
    }

    if (!context.isAuthenticated || !context.profile) {
      return NextResponse.json({
        authenticated: false,
        dbConfigured: true,
        profile: null,
        rider: null,
      });
    }

    return NextResponse.json({
      authenticated: true,
      dbConfigured: true,
      profile: {
        id: context.profile.id,
        role: context.profile.role,
        accountStatus: context.profile.account_status,
        fullName: context.profile.full_name,
      },
      rider: context.rider
        ? {
            approvalStatus: context.rider.approval_status,
            pilotAreaCode: context.rider.pilot_area_code,
            vehicleType: context.rider.vehicle_type,
            isOnline: context.rider.is_online,
          }
        : null,
    });
  } catch {
    return NextResponse.json(
      { error: 'Unable to verify authentication session.' },
      { status: 500 }
    );
  }
}
