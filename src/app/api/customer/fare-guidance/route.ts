import { NextResponse, type NextRequest } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { loadAuthoritativeMarketplaceConfig } from '@/lib/marketplace/config';
import {
  isValidCoordinatePair,
  resolveActiveZoneForPoint,
} from '@/lib/marketplace/geo';
import { resolveDirectionalFareGuidance } from '@/lib/marketplace/fares';
import type {
  DirectionalRoutePriceRecord,
  DirectionalZonePriceRecord,
  LandmarkRecord,
  ZoneRecord,
} from '@/types/database';

/**
 * POST /api/customer/fare-guidance
 * Authoritatively validates pickup coordinates (or optional verified pickup landmark)
 * against active `public.zones` polygons on the server, accepts ANY destination
 * (map pin inside/outside active zones, active service zone, custom place name,
 * or optional verified landmark), and returns indicative directional fare guidance
 * when published (directional route price -> directional zone price -> null).
 */
export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Malformed JSON request body.' },
      { status: 400 }
    );
  }

  if (!body || typeof body !== 'object') {
    return NextResponse.json(
      { error: 'Invalid fare guidance request.' },
      { status: 400 }
    );
  }

  const input = body as Record<string, unknown>;
  const destinationLandmarkId =
    typeof input.destinationLandmarkId === 'string' &&
    input.destinationLandmarkId.trim()
      ? input.destinationLandmarkId.trim()
      : typeof input.dropoffLandmarkId === 'string' &&
          input.dropoffLandmarkId.trim()
        ? input.dropoffLandmarkId.trim()
        : null;
  const destinationZoneId =
    typeof input.destinationZoneId === 'string' && input.destinationZoneId.trim()
      ? input.destinationZoneId.trim()
      : typeof input.dropoffZoneId === 'string' && input.dropoffZoneId.trim()
        ? input.dropoffZoneId.trim()
        : null;
  const destinationLabel =
    typeof input.destinationLabel === 'string' && input.destinationLabel.trim()
      ? input.destinationLabel.trim().slice(0, 160)
      : typeof input.dropoffLabel === 'string' && input.dropoffLabel.trim()
        ? input.dropoffLabel.trim().slice(0, 160)
        : null;

  const rawDestLat = input.destinationLatitude ?? input.dropoffLatitude;
  const rawDestLng = input.destinationLongitude ?? input.dropoffLongitude;
  const destinationLat =
    rawDestLat !== undefined && rawDestLat !== null && rawDestLat !== ''
      ? Number(rawDestLat)
      : null;
  const destinationLng =
    rawDestLng !== undefined && rawDestLng !== null && rawDestLng !== ''
      ? Number(rawDestLng)
      : null;
  const hasDestCoords =
    destinationLat !== null || destinationLng !== null;

  if (hasDestCoords && !isValidCoordinatePair(destinationLat, destinationLng)) {
    return NextResponse.json(
      { error: 'Destination map coordinates must be valid latitude and longitude values.' },
      { status: 400 }
    );
  }

  if (
    !destinationLandmarkId &&
    !destinationZoneId &&
    !hasDestCoords &&
    !destinationLabel
  ) {
    return NextResponse.json(
      { error: 'Pin a destination on the map, choose a service zone, enter a place name, or pick an optional landmark.' },
      { status: 400 }
    );
  }

  const pickupLandmarkId =
    typeof input.pickupLandmarkId === 'string' && input.pickupLandmarkId.trim()
      ? input.pickupLandmarkId.trim()
      : null;
  const pickupLat =
    input.pickupLatitude !== undefined && input.pickupLatitude !== null
      ? Number(input.pickupLatitude)
      : null;
  const pickupLng =
    input.pickupLongitude !== undefined && input.pickupLongitude !== null
      ? Number(input.pickupLongitude)
      : null;

  if (!pickupLandmarkId && !isValidCoordinatePair(pickupLat, pickupLng)) {
    return NextResponse.json(
      {
        error:
          'Provide valid pickup GPS coordinates or choose a verified pickup landmark.',
      },
      { status: 400 }
    );
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: 'Marketplace service is not configured.' },
      { status: 503 }
    );
  }

  const [zonesRes, dropoffLandmarkRes] = await Promise.all([
    supabase
      .from('zones')
      .select('id, pilot_area_code, code, name, boundary_geojson, is_active')
      .eq('is_active', true),
    destinationLandmarkId
      ? supabase
          .from('landmarks')
          .select('id, zone_id, name, latitude, longitude, is_verified, is_active')
          .eq('id', destinationLandmarkId)
          .eq('is_verified', true)
          .eq('is_active', true)
          .maybeSingle<
            Pick<
              LandmarkRecord,
              | 'id'
              | 'zone_id'
              | 'name'
              | 'latitude'
              | 'longitude'
              | 'is_verified'
              | 'is_active'
            >
          >()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (zonesRes.error) {
    return NextResponse.json(
      { error: 'Unable to verify active service zones right now.' },
      { status: 500 }
    );
  }

  if (destinationLandmarkId && !dropoffLandmarkRes.data) {
    return NextResponse.json(
      { error: 'Selected destination landmark is not verified and active.' },
      { status: 404 }
    );
  }

  const activeZones = (zonesRes.data ?? []) as Pick<
    ZoneRecord,
    'id' | 'pilot_area_code' | 'code' | 'name' | 'boundary_geojson' | 'is_active'
  >[];

  // Resolve optional dropoff zone:
  // - If landmark chosen -> its zone (if active)
  // - Else if map pin provided -> matching active zone if inside one, else null (outside active zone is ALLOWED!)
  // - Else if explicit active zone chosen -> that zone (same zone as pickup is ALLOWED!)
  // - Else custom place label -> null (anywhere is ALLOWED!)
  let dropoffZone: (typeof activeZones)[number] | null = null;
  if (dropoffLandmarkRes.data) {
    dropoffZone =
      activeZones.find((z) => z.id === dropoffLandmarkRes.data!.zone_id) ?? null;
  } else if (hasDestCoords) {
    dropoffZone = resolveActiveZoneForPoint(
      { latitude: destinationLat as number, longitude: destinationLng as number },
      activeZones
    );
  } else if (destinationZoneId) {
    dropoffZone = activeZones.find((z) => z.id === destinationZoneId) ?? null;
    if (!dropoffZone) {
      return NextResponse.json(
        { error: 'Selected destination zone is not currently active.' },
        { status: 404 }
      );
    }
  }

  let resolvedPickupZone: (typeof activeZones)[number] | null = null;
  let resolvedPickupLandmarkId: string | null = null;
  let resolvedPickupLabel = '';

  if (pickupLandmarkId) {
    if (destinationLandmarkId && pickupLandmarkId === destinationLandmarkId) {
      return NextResponse.json(
        { error: 'Pickup and destination landmarks must be different.' },
        { status: 400 }
      );
    }
    const { data: pickupLm } = await supabase
      .from('landmarks')
      .select('id, zone_id, name, is_verified, is_active')
      .eq('id', pickupLandmarkId)
      .eq('is_verified', true)
      .eq('is_active', true)
      .maybeSingle<
        Pick<LandmarkRecord, 'id' | 'zone_id' | 'name' | 'is_verified' | 'is_active'>
      >();

    if (!pickupLm) {
      return NextResponse.json(
        { error: 'Selected pickup landmark is not verified and active.' },
        { status: 404 }
      );
    }

    resolvedPickupZone =
      activeZones.find((z) => z.id === pickupLm.zone_id) ?? null;
    resolvedPickupLandmarkId = pickupLm.id;
    resolvedPickupLabel = pickupLm.name;
  } else {
    resolvedPickupZone = resolveActiveZoneForPoint(
      { latitude: pickupLat as number, longitude: pickupLng as number },
      activeZones
    );
    resolvedPickupLabel = resolvedPickupZone
      ? `${resolvedPickupZone.name} pickup`
      : '';
  }

  if (!resolvedPickupZone) {
    return NextResponse.json(
      {
        inServiceArea: false,
        error:
          'Your pickup location is outside active ZOGBEM service zones. Move your pickup pin inside a shaded active service zone.',
      },
      { status: 422 }
    );
  }

  const [config, routePricesRes, zonePricesRes] = await Promise.all([
    loadAuthoritativeMarketplaceConfig(supabase),
    resolvedPickupLandmarkId && destinationLandmarkId
      ? supabase
          .from('directional_route_prices')
          .select('*')
          .eq('origin_landmark_id', resolvedPickupLandmarkId)
          .eq('destination_landmark_id', destinationLandmarkId)
          .eq('is_active', true)
      : Promise.resolve({ data: [] }),
    dropoffZone
      ? supabase
          .from('directional_zone_prices')
          .select('*')
          .eq('origin_zone_id', resolvedPickupZone.id)
          .eq('destination_zone_id', dropoffZone.id)
          .eq('is_active', true)
      : Promise.resolve({ data: [] }),
  ]);

  const resolvedGuidance = resolveDirectionalFareGuidance({
    originLandmarkId: resolvedPickupLandmarkId,
    destinationLandmarkId,
    originZoneId: resolvedPickupZone.id,
    destinationZoneId: dropoffZone?.id ?? null,
    routePrices: (routePricesRes.data ?? []) as DirectionalRoutePriceRecord[],
    zonePrices: (zonePricesRes.data ?? []) as DirectionalZonePriceRecord[],
  });

  const guidance =
    resolvedGuidance.source !== 'none' &&
    resolvedGuidance.minFareNgn !== null &&
    resolvedGuidance.recommendedFareNgn !== null &&
    resolvedGuidance.maxFareNgn !== null
      ? {
          minFareNgn: resolvedGuidance.minFareNgn,
          recommendedFareNgn: resolvedGuidance.recommendedFareNgn,
          maxFareNgn: resolvedGuidance.maxFareNgn,
          source:
            resolvedGuidance.source === 'directional_route'
              ? ('route' as const)
              : ('zone' as const),
          directionLabel: dropoffZone
            ? `${resolvedPickupZone.name} → ${dropoffZone.name}`
            : `${resolvedPickupZone.name} → Destination`,
        }
      : null;

  return NextResponse.json(
    {
      inServiceArea: true,
      pilotAreaCode: resolvedPickupZone.pilot_area_code,
      pickupZone: {
        id: resolvedPickupZone.id,
        code: resolvedPickupZone.code,
        name: resolvedPickupZone.name,
      },
      dropoffZone: dropoffZone
        ? {
            id: dropoffZone.id,
            code: dropoffZone.code,
            name: dropoffZone.name,
          }
        : null,
      destinationInsideActiveZone: Boolean(dropoffZone),
      pickupAreaLabel: resolvedPickupLabel,
      guidance,
      // Fare guidance is indicative only and never blocks custom/same-zone/out-of-zone destinations
      fareGuidanceRequired:
        Boolean(guidance) && config.requireFareGuidanceForRequest,
    },
    { status: 200 }
  );
}
