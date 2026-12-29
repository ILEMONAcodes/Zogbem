import {
  haversineDistanceMeters,
  isValidCoordinatePair,
  type GeoPoint,
} from '@/lib/marketplace/geo';
import type {
  DirectionalRoutePriceRecord,
  DirectionalZonePriceRecord,
} from '@/types/database';

export interface DirectionalFareGuidance {
  source: 'directional_route' | 'directional_zone' | 'none';
  minFareNgn: number | null;
  recommendedFareNgn: number | null;
  maxFareNgn: number | null;
  pricingId: string | null;
  /**
   * Optional nearest/representative verified landmark IDs used ONLY to look up
   * indicative route pricing. Actual trip coordinates are NEVER altered.
   */
  pricingReferenceOriginLandmarkId?: string | null;
  pricingReferenceDestinationLandmarkId?: string | null;
}

export interface PricingReferenceLandmark {
  id: string;
  zone_id: string;
  name: string;
  latitude: number;
  longitude: number;
  is_verified: boolean;
  is_active: boolean;
}

export const DEFAULT_PRICING_REFERENCE_RADIUS_M = 500;

/**
 * Finds the nearest active, administrator-verified landmark within
 * `maxDistanceMeters` to use strictly as an indicative pricing reference.
 * Does NOT alter or replace the customer's actual pickup/destination coordinates.
 */
export function findNearestPricingReferenceLandmark(params: {
  point: GeoPoint | null | undefined;
  landmarks: readonly PricingReferenceLandmark[];
  maxDistanceMeters?: number;
}): { landmark: PricingReferenceLandmark; distanceMeters: number } | null {
  const { point, landmarks } = params;
  const maxDistanceMeters =
    params.maxDistanceMeters ?? DEFAULT_PRICING_REFERENCE_RADIUS_M;

  if (!point || !isValidCoordinatePair(point.latitude, point.longitude)) {
    return null;
  }

  let best: { landmark: PricingReferenceLandmark; distanceMeters: number } | null =
    null;

  for (const lm of landmarks) {
    if (
      !lm.is_verified ||
      !lm.is_active ||
      !isValidCoordinatePair(lm.latitude, lm.longitude)
    ) {
      continue;
    }

    const distanceMeters = haversineDistanceMeters(point, {
      latitude: lm.latitude,
      longitude: lm.longitude,
    });

    if (distanceMeters > maxDistanceMeters) {
      continue;
    }

    if (
      !best ||
      distanceMeters < best.distanceMeters ||
      (distanceMeters === best.distanceMeters &&
        lm.id.localeCompare(best.landmark.id) < 0)
    ) {
      best = { landmark: lm, distanceMeters };
    }
  }

  return best;
}

/**
 * Pure directional fare guidance resolver.
 *
 * Priority:
 *   1. Active directional route price matching exact (origin_landmark_id -> destination_landmark_id)
 *      when originLandmarkId and destinationLandmarkId are provided. Strictly directional: A -> B NEVER falls back to B -> A.
 *   2. Active directional zone price matching exact (origin_zone_id -> destination_zone_id).
 *      Strictly directional: Zone A -> Zone B NEVER falls back to Zone B -> Zone A.
 *   3. No guidance (`source: 'none'`, all fare fields null).
 */
export function resolveDirectionalFareGuidance(params: {
  originLandmarkId?: string | null;
  destinationLandmarkId?: string | null;
  originZoneId: string;
  destinationZoneId?: string | null;
  routePrices: readonly DirectionalRoutePriceRecord[];
  zonePrices: readonly DirectionalZonePriceRecord[];
}): DirectionalFareGuidance {
  if (params.originLandmarkId && params.destinationLandmarkId) {
    const routeMatch = params.routePrices.find(
      (rp) =>
        rp.is_active &&
        rp.origin_landmark_id === params.originLandmarkId &&
        rp.destination_landmark_id === params.destinationLandmarkId
    );
    if (routeMatch) {
      return {
        source: 'directional_route',
        minFareNgn: routeMatch.min_fare_ngn,
        recommendedFareNgn: routeMatch.recommended_fare_ngn,
        maxFareNgn: routeMatch.max_fare_ngn,
        pricingId: routeMatch.id,
        pricingReferenceOriginLandmarkId: routeMatch.origin_landmark_id,
        pricingReferenceDestinationLandmarkId:
          routeMatch.destination_landmark_id,
      };
    }
  }

  if (params.destinationZoneId) {
    const zoneMatch = params.zonePrices.find(
      (zp) =>
        zp.is_active &&
        zp.origin_zone_id === params.originZoneId &&
        zp.destination_zone_id === params.destinationZoneId
    );
    if (zoneMatch) {
      return {
        source: 'directional_zone',
        minFareNgn: zoneMatch.min_fare_ngn,
        recommendedFareNgn: zoneMatch.recommended_fare_ngn,
        maxFareNgn: zoneMatch.max_fare_ngn,
        pricingId: zoneMatch.id,
        pricingReferenceOriginLandmarkId: null,
        pricingReferenceDestinationLandmarkId: null,
      };
    }
  }

  return {
    source: 'none',
    minFareNgn: null,
    recommendedFareNgn: null,
    maxFareNgn: null,
    pricingId: null,
    pricingReferenceOriginLandmarkId: null,
    pricingReferenceDestinationLandmarkId: null,
  };
}

/**
 * Landmark-independent indicative fare estimator.
 *
 * Separates pricing-reference landmarks from actual journey coordinates:
 *   1. If explicit optional landmark references are provided, tries exact
 *      directional route pricing first.
 *   2. If no route match was found and actual pickup/destination coordinates +
 *      verified reference landmarks are available, checks the nearest verified
 *      reference landmark pair within `maxReferenceDistanceMeters` strictly for
 *      pricing estimation — leaving actual trip coordinates untouched.
 *   3. Falls back to directional zone pricing (including same-zone pairs) when
 *      both pickup and destination fall inside active zones.
 *   4. Returns `source: 'none'` (all nulls) when no published fare guide exists;
 *      missing fare guidance never blocks ride-request submission.
 */
export function estimateIndicativeFareGuidance(params: {
  pickupPoint?: GeoPoint | null;
  dropoffPoint?: GeoPoint | null;
  originLandmarkId?: string | null;
  destinationLandmarkId?: string | null;
  originZoneId: string;
  destinationZoneId?: string | null;
  landmarks?: readonly PricingReferenceLandmark[];
  routePrices: readonly DirectionalRoutePriceRecord[];
  zonePrices: readonly DirectionalZonePriceRecord[];
  maxReferenceDistanceMeters?: number;
}): DirectionalFareGuidance {
  // 1) Explicit optional landmark references -> directional route price
  if (params.originLandmarkId && params.destinationLandmarkId) {
    const explicitRoute = resolveDirectionalFareGuidance({
      originLandmarkId: params.originLandmarkId,
      destinationLandmarkId: params.destinationLandmarkId,
      originZoneId: params.originZoneId,
      destinationZoneId: null,
      routePrices: params.routePrices,
      zonePrices: [],
    });
    if (explicitRoute.source === 'directional_route') {
      return explicitRoute;
    }
  }

  // 2) Coordinate-driven nearest pricing-reference landmarks (without mutating trip endpoints)
  if (
    params.pickupPoint &&
    params.dropoffPoint &&
    params.landmarks &&
    params.landmarks.length > 0
  ) {
    const nearestOrigin = params.originLandmarkId
      ? { id: params.originLandmarkId }
      : findNearestPricingReferenceLandmark({
          point: params.pickupPoint,
          landmarks: params.landmarks,
          maxDistanceMeters: params.maxReferenceDistanceMeters,
        })?.landmark ?? null;

    const nearestDest = params.destinationLandmarkId
      ? { id: params.destinationLandmarkId }
      : findNearestPricingReferenceLandmark({
          point: params.dropoffPoint,
          landmarks: params.landmarks,
          maxDistanceMeters: params.maxReferenceDistanceMeters,
        })?.landmark ?? null;

    if (nearestOrigin && nearestDest && nearestOrigin.id !== nearestDest.id) {
      const inferredRoute = resolveDirectionalFareGuidance({
        originLandmarkId: nearestOrigin.id,
        destinationLandmarkId: nearestDest.id,
        originZoneId: params.originZoneId,
        destinationZoneId: null,
        routePrices: params.routePrices,
        zonePrices: [],
      });
      if (inferredRoute.source === 'directional_route') {
        return inferredRoute;
      }
    }
  }

  // 3) Directional zone fallback (works with zero landmarks, including same-zone)
  return resolveDirectionalFareGuidance({
    originLandmarkId: null,
    destinationLandmarkId: null,
    originZoneId: params.originZoneId,
    destinationZoneId: params.destinationZoneId,
    routePrices: [],
    zonePrices: params.zonePrices,
  });
}

export function validateWholeNairaFare(
  amount: unknown,
  label = 'Fare'
): { ok: true; value: number } | { ok: false; error: string } {
  const num =
    typeof amount === 'number'
      ? amount
      : typeof amount === 'string' && amount.trim() !== ''
        ? Number(amount.trim())
        : NaN;

  if (!Number.isFinite(num) || !Number.isInteger(num)) {
    return { ok: false, error: `${label} must be a whole-naira integer.` };
  }
  if (num < 50 || num > 100000) {
    return {
      ok: false,
      error: `${label} must be between ₦50 and ₦100,000.`,
    };
  }
  return { ok: true, value: num };
}

export function validateFareBand(params: {
  minFareNgn: unknown;
  recommendedFareNgn: unknown;
  maxFareNgn: unknown;
}):
  | {
      ok: true;
      minFareNgn: number;
      recommendedFareNgn: number;
      maxFareNgn: number;
    }
  | { ok: false; error: string } {
  const min = validateWholeNairaFare(params.minFareNgn, 'Minimum fare');
  if (!min.ok) return min;
  const rec = validateWholeNairaFare(
    params.recommendedFareNgn,
    'Recommended fare'
  );
  if (!rec.ok) return rec;
  const max = validateWholeNairaFare(params.maxFareNgn, 'Maximum fare');
  if (!max.ok) return max;

  if (min.value > rec.value || rec.value > max.value) {
    return {
      ok: false,
      error: 'Fare guidance must satisfy minimum <= recommended <= maximum.',
    };
  }

  return {
    ok: true,
    minFareNgn: min.value,
    recommendedFareNgn: rec.value,
    maxFareNgn: max.value,
  };
}
