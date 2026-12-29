import { NextResponse, type NextRequest } from 'next/server';
import {
  getServerAuthContext,
  requireCustomerSession,
} from '@/lib/auth/server-auth';
import {
  createSupabaseCustomerServerClient,
  createSupabaseServerClient,
} from '@/lib/supabase/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { loadAuthoritativeMarketplaceConfig } from '@/lib/marketplace/config';
import { isValidCoordinatePair, type GeoPoint } from '@/lib/marketplace/geo';
import { isPostAgreementStatus } from '@/lib/marketplace/projections';
import { calculateAssignedRideRoutes } from '@/lib/marketplace/routing';
import {
  evaluateRiderDispatchLocationSnapshot,
  type RiderDispatchLocationSnapshot,
} from '@/lib/marketplace/routing-types';
import type { LandmarkRecord, RideRequestRecord } from '@/types/database';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/rides/[requestId]/routes
 *
 * Returns consistent dual-segment road routes for an assigned ride:
 *   - Segment A: Rider's dispatch location snapshot -> Customer actual pickup
 *   - Segment B: Customer actual pickup -> Customer actual destination
 *
 * Strict access control & privacy guarantees:
 *   - Accessible ONLY to the ride's authenticated customer OR the matched
 *     approved rider (verified via session-bound RLS client + explicit actor
 *     ownership check).
 *   - Supports ZOGBEM's isolated customer cookie session (`x-zogbem-portal: customer`)
 *     alongside the rider session.
 *   - Rider dispatch location is NEVER queried or exposed before mutual
 *     agreement (`agreed` / `rider_en_route` / `in_progress` / `completed`),
 *     NEVER exposed to unrelated customers or public callers, and NEVER
 *     substituted with a home address or arbitrary zone center.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ requestId: string }> }
) {
  const { requestId } = await context.params;
  if (!requestId || !UUID_REGEX.test(requestId)) {
    return NextResponse.json(
      { error: 'Invalid ride request identifier.' },
      { status: 400 }
    );
  }

  const portalHint = request.headers.get('x-zogbem-portal')?.toLowerCase();

  let actorRole: 'customer' | 'rider' | null = null;
  let ride: RideRequestRecord | null = null;

  // 1) Resolve authenticated participant via isolated customer session or rider session
  const customerAuth = await requireCustomerSession();
  if (portalHint === 'customer') {
    if (!customerAuth.ok) {
      return NextResponse.json(
        { error: 'Customer authentication is required.' },
        { status: 401 }
      );
    }
    const customerSupabase = await createSupabaseCustomerServerClient();
    if (!customerSupabase) {
      return NextResponse.json(
        { error: 'Marketplace service is not configured.' },
        { status: 503 }
      );
    }
    const { data } = await customerSupabase
      .from('ride_requests')
      .select('*')
      .eq('id', requestId)
      .eq('customer_id', customerAuth.customer.customerId)
      .maybeSingle<RideRequestRecord>();

    if (!data) {
      return NextResponse.json(
        { error: 'Ride request not found.' },
        { status: 404 }
      );
    }
    actorRole = 'customer';
    ride = data;
  } else {
    const auth = await getServerAuthContext();
    if (!auth.dbConfigured) {
      return NextResponse.json(
        { error: 'Marketplace service is not configured.' },
        { status: 503 }
      );
    }

    if (
      auth.isAuthenticated &&
      auth.profile?.role === 'rider' &&
      !auth.isAnonymous
    ) {
      const riderSupabase = await createSupabaseServerClient();
      if (!riderSupabase) {
        return NextResponse.json(
          { error: 'Supabase client is unavailable.' },
          { status: 503 }
        );
      }

      const { data } = await riderSupabase
        .from('ride_requests')
        .select('*')
        .eq('id', requestId)
        .eq('matched_rider_id', auth.profile.id)
        .maybeSingle<RideRequestRecord>();

      if (data) {
        actorRole = 'rider';
        ride = data;
      }
    }

    // Fallback to isolated customer session when default session isn't the matched rider
    if (!ride && customerAuth.ok) {
      const customerSupabase = await createSupabaseCustomerServerClient();
      if (customerSupabase) {
        const { data } = await customerSupabase
          .from('ride_requests')
          .select('*')
          .eq('id', requestId)
          .eq('customer_id', customerAuth.customer.customerId)
          .maybeSingle<RideRequestRecord>();
        if (data) {
          actorRole = 'customer';
          ride = data;
        }
      }
    }

    if (!ride) {
      const isSignedIn = auth.isAuthenticated || customerAuth.ok;
      return NextResponse.json(
        {
          error: isSignedIn
            ? 'You are not authorized to view routes for this ride.'
            : 'Authentication is required to view ride routes.',
        },
        { status: isSignedIn ? 403 : 401 }
      );
    }
  }

  // 2) Only expose rider approach details AFTER mutual agreement & assignment
  const isAssignedPostAgreement = Boolean(
    ride.matched_rider_id && isPostAgreementStatus(ride.status)
  );

  // Resolve actual pickup and destination coordinates (landmarks are fallback ONLY
  // when separate coordinates were not stored — never overriding actual coordinates).
  let pickupPoint: GeoPoint | null =
    ride.pickup_latitude !== null &&
    ride.pickup_latitude !== undefined &&
    ride.pickup_longitude !== null &&
    ride.pickup_longitude !== undefined &&
    isValidCoordinatePair(Number(ride.pickup_latitude), Number(ride.pickup_longitude))
      ? {
          latitude: Number(ride.pickup_latitude),
          longitude: Number(ride.pickup_longitude),
        }
      : null;

  let dropoffPoint: GeoPoint | null =
    ride.dropoff_latitude !== null &&
    ride.dropoff_latitude !== undefined &&
    ride.dropoff_longitude !== null &&
    ride.dropoff_longitude !== undefined &&
    isValidCoordinatePair(Number(ride.dropoff_latitude), Number(ride.dropoff_longitude))
      ? {
          latitude: Number(ride.dropoff_latitude),
          longitude: Number(ride.dropoff_longitude),
        }
      : null;

  let riderDispatchLocation: RiderDispatchLocationSnapshot = {
    status: 'missing',
    latitude: null,
    longitude: null,
    recordedAt: null,
    ageMinutesAtAssignment: null,
    unavailableReason: isAssignedPostAgreement
      ? 'Rider dispatch location was not recorded, so an approach route and ETA cannot be estimated.'
      : 'Rider approach estimate is available only after a rider is assigned and the fare is agreed.',
  };

  try {
    const admin = createSupabaseAdminClient();

    // Only look up landmark coords if actual coordinate columns are missing
    const landmarkIdsToLoad: string[] = [];
    if (!pickupPoint && ride.pickup_landmark_id) {
      landmarkIdsToLoad.push(ride.pickup_landmark_id);
    }
    if (!dropoffPoint && ride.dropoff_landmark_id) {
      landmarkIdsToLoad.push(ride.dropoff_landmark_id);
    }

    const [landmarksRes, config, riderRes] = await Promise.all([
      landmarkIdsToLoad.length > 0
        ? admin
            .from('landmarks')
            .select('id, latitude, longitude')
            .in('id', landmarkIdsToLoad)
        : Promise.resolve({ data: [] }),
      loadAuthoritativeMarketplaceConfig(admin),
      isAssignedPostAgreement && ride.matched_rider_id
        ? admin
            .from('riders')
            .select('current_latitude, current_longitude, location_updated_at')
            .eq('profile_id', ride.matched_rider_id)
            .maybeSingle<{
              current_latitude: number | null;
              current_longitude: number | null;
              location_updated_at: string | null;
            }>()
        : Promise.resolve({ data: null }),
    ]);

    const landmarkMap = new Map(
      ((landmarksRes.data ?? []) as Pick<
        LandmarkRecord,
        'id' | 'latitude' | 'longitude'
      >[]).map((lm) => [lm.id, lm])
    );

    if (!pickupPoint && ride.pickup_landmark_id) {
      const lm = landmarkMap.get(ride.pickup_landmark_id);
      if (lm && isValidCoordinatePair(Number(lm.latitude), Number(lm.longitude))) {
        pickupPoint = {
          latitude: Number(lm.latitude),
          longitude: Number(lm.longitude),
        };
      }
    }

    if (!dropoffPoint && ride.dropoff_landmark_id) {
      const lm = landmarkMap.get(ride.dropoff_landmark_id);
      if (lm && isValidCoordinatePair(Number(lm.latitude), Number(lm.longitude))) {
        dropoffPoint = {
          latitude: Number(lm.latitude),
          longitude: Number(lm.longitude),
        };
      }
    }

    if (isAssignedPostAgreement && riderRes.data) {
      const assignedAt =
        ride.rider_agreed_at && ride.customer_agreed_at
          ? Date.parse(ride.rider_agreed_at) >= Date.parse(ride.customer_agreed_at)
            ? ride.rider_agreed_at
            : ride.customer_agreed_at
          : ride.rider_agreed_at ?? ride.customer_agreed_at ?? ride.updated_at;

      riderDispatchLocation = evaluateRiderDispatchLocationSnapshot({
        latitude: riderRes.data.current_latitude,
        longitude: riderRes.data.current_longitude,
        locationUpdatedAt: riderRes.data.location_updated_at,
        assignedAt,
        staleThresholdMinutes: config.riderLocationStaleMinutes,
      });
    }
  } catch {
    // Graceful degradation if service-role key is unavailable in local dev
  }

  // Never leak exact pickup point to a rider pre-agreement (defense in depth:
  // riders can only query rows where matched_rider_id === auth.profile.id anyway)
  const effectivePickupPoint =
    actorRole === 'rider' && !isAssignedPostAgreement ? null : pickupPoint;

  const routes = await calculateAssignedRideRoutes({
    riderDispatchLocation,
    pickupPoint: effectivePickupPoint,
    dropoffPoint,
  });

  return NextResponse.json(
    {
      rideId: ride.id,
      status: ride.status,
      pickupPoint: effectivePickupPoint,
      dropoffPoint,
      routes,
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}
