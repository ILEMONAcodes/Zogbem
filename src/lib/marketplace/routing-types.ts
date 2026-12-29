/**
 * Shared client- and server-safe types, formatting helpers, polyline decoder,
 * and rider dispatch snapshot evaluation logic for ZOGBEM road routing.
 *
 * Architectural boundaries:
 *   - Road route calculation supplies road distance (km), indicative journey
 *     duration (min), and road geometry (Leaflet [lat, lng] polyline).
 *   - Straight-line (Haversine) distance is NEVER substituted for road distance.
 *   - Route calculation is strictly separate from directional fare guidance.
 */

import { isValidCoordinatePair } from '@/lib/marketplace/geo';

export type RoadRouteProvider = 'valhalla' | 'osrm';
export type RoadTravelProfile = 'motorcycle' | 'driving';

export interface RoadRouteSegment {
  status: 'ok' | 'unavailable';
  distanceKm: number | null;
  distanceMeters: number | null;
  durationMinutes: number | null;
  durationSeconds: number | null;
  /** Ordered [latitude, longitude] coordinate pairs for Leaflet Polyline */
  geometry: Array<[number, number]>;
  provider: RoadRouteProvider | null;
  profile: RoadTravelProfile | null;
  unavailableReason: string | null;
}

export interface RiderDispatchLocationSnapshot {
  status: 'available' | 'missing' | 'stale';
  latitude: number | null;
  longitude: number | null;
  recordedAt: string | null;
  /** Age of the rider's location relative to ride assignment time (in whole minutes) */
  ageMinutesAtAssignment: number | null;
  unavailableReason: string | null;
}

export interface CombinedJourneyEstimate {
  totalDistanceKm: number;
  totalDurationMinutes: number;
  approachDurationMinutes: number;
  tripDurationMinutes: number;
}

export interface AssignedRideJourneyRoutes {
  /** Segment A: Rider dispatch snapshot -> Customer actual pickup */
  approach: RoadRouteSegment;
  /** Segment B: Customer actual pickup -> Customer actual destination */
  trip: RoadRouteSegment;
  /** Combined totals populated ONLY when both approach and trip road routes succeeded */
  combined: CombinedJourneyEstimate | null;
  riderDispatchLocation: RiderDispatchLocationSnapshot;
  computedAt: string;
}

export const DEFAULT_MAX_SNAPSHOT_DISPLAY_MINUTES = 45;

export function createUnavailableRouteSegment(reason: string): RoadRouteSegment {
  return {
    status: 'unavailable',
    distanceKm: null,
    distanceMeters: null,
    durationMinutes: null,
    durationSeconds: null,
    geometry: [],
    provider: null,
    profile: null,
    unavailableReason: reason,
  };
}

/**
 * Decodes an encoded polyline string (Valhalla uses precision = 6; standard
 * Google polyline uses precision = 5) into validated [latitude, longitude] pairs.
 */
export function decodeEncodedPolyline(
  encoded: string,
  precision: 5 | 6 = 6
): Array<[number, number]> {
  if (!encoded || typeof encoded !== 'string') {
    return [];
  }

  const factor = Math.pow(10, precision);
  const coordinates: Array<[number, number]> = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  const len = encoded.length;

  while (index < len) {
    let shift = 0;
    let result = 0;
    let byte = 0;

    do {
      if (index >= len) return coordinates;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);

    const deltaLat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += deltaLat;

    shift = 0;
    result = 0;
    do {
      if (index >= len) return coordinates;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);

    const deltaLng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lng += deltaLng;

    const decodedLat = Number((lat / factor).toFixed(6));
    const decodedLng = Number((lng / factor).toFixed(6));
    if (isValidCoordinatePair(decodedLat, decodedLng)) {
      coordinates.push([decodedLat, decodedLng]);
    }
  }

  return coordinates;
}

/**
 * Evaluates whether a matched rider's recorded dispatch location is present and
 * fresh enough to provide a credible approach estimate without live GPS tracking.
 *
 * Rules:
 *   - Missing coordinates or missing timestamp => status: 'missing'
 *   - Location already older than `staleThresholdMinutes` at assignment time,
 *     OR older than `maxSnapshotDisplayMinutes` relative to `now` => status: 'stale'
 *   - Never substitutes home address or zone center.
 */
export function evaluateRiderDispatchLocationSnapshot(params: {
  latitude: number | null | undefined;
  longitude: number | null | undefined;
  locationUpdatedAt: string | null | undefined;
  assignedAt: string | null | undefined;
  staleThresholdMinutes: number;
  maxSnapshotDisplayMinutes?: number;
  now?: Date;
}): RiderDispatchLocationSnapshot {
  const { latitude, longitude, locationUpdatedAt, assignedAt } = params;
  const nowMs = (params.now ?? new Date()).getTime();
  const maxDisplayMins =
    params.maxSnapshotDisplayMinutes ?? DEFAULT_MAX_SNAPSHOT_DISPLAY_MINUTES;

  if (
    latitude === null ||
    latitude === undefined ||
    longitude === null ||
    longitude === undefined ||
    !isValidCoordinatePair(Number(latitude), Number(longitude)) ||
    !locationUpdatedAt
  ) {
    return {
      status: 'missing',
      latitude: null,
      longitude: null,
      recordedAt: null,
      ageMinutesAtAssignment: null,
      unavailableReason:
        'Rider dispatch location was not recorded, so an approach route and ETA cannot be estimated.',
    };
  }

  const recordedMs = Date.parse(locationUpdatedAt);
  if (!Number.isFinite(recordedMs)) {
    return {
      status: 'missing',
      latitude: null,
      longitude: null,
      recordedAt: null,
      ageMinutesAtAssignment: null,
      unavailableReason:
        'Rider dispatch location timestamp is invalid, so an approach estimate is unavailable.',
    };
  }

  const assignedMs =
    assignedAt && Number.isFinite(Date.parse(assignedAt))
      ? Date.parse(assignedAt)
      : nowMs;

  const ageAtAssignmentMs = Math.max(0, assignedMs - recordedMs);
  const ageAtAssignmentMinutes = Math.round(ageAtAssignmentMs / 60_000);
  const totalAgeMs = Math.max(0, nowMs - recordedMs);

  const staleThresholdMs = Math.max(1, params.staleThresholdMinutes) * 60_000;
  const maxDisplayMs = Math.max(staleThresholdMs, maxDisplayMins * 60_000);

  if (ageAtAssignmentMs > staleThresholdMs || totalAgeMs > maxDisplayMs) {
    return {
      status: 'stale',
      latitude: null,
      longitude: null,
      recordedAt: locationUpdatedAt,
      ageMinutesAtAssignment: ageAtAssignmentMinutes,
      unavailableReason:
        'Rider dispatch location is too old to provide a credible approach route or ETA estimate.',
    };
  }

  return {
    status: 'available',
    latitude: Number(latitude),
    longitude: Number(longitude),
    recordedAt: locationUpdatedAt,
    ageMinutesAtAssignment: ageAtAssignmentMinutes,
    unavailableReason: null,
  };
}

/**
 * Computes combined approach + ride summary ONLY when both road segments
 * succeeded. Never fabricates totals from partial or unavailable segments.
 */
export function buildCombinedJourneyEstimate(
  approach: RoadRouteSegment,
  trip: RoadRouteSegment
): CombinedJourneyEstimate | null {
  if (
    approach.status !== 'ok' ||
    trip.status !== 'ok' ||
    approach.distanceKm === null ||
    trip.distanceKm === null ||
    approach.durationMinutes === null ||
    trip.durationMinutes === null
  ) {
    return null;
  }

  return {
    totalDistanceKm: Number((approach.distanceKm + trip.distanceKm).toFixed(1)),
    totalDurationMinutes: approach.durationMinutes + trip.durationMinutes,
    approachDurationMinutes: approach.durationMinutes,
    tripDurationMinutes: trip.durationMinutes,
  };
}

export function formatRouteDistanceKm(distanceKm: number | null): string {
  if (distanceKm === null || !Number.isFinite(distanceKm)) {
    return 'Unavailable';
  }
  if (distanceKm < 0.1) {
    return '<0.1 km';
  }
  return `${distanceKm.toFixed(1)} km`;
}

export function formatRouteDurationMin(durationMinutes: number | null): string {
  if (durationMinutes === null || !Number.isFinite(durationMinutes)) {
    return 'Unavailable';
  }
  if (durationMinutes < 1) {
    return '<1 min';
  }
  return `~${Math.round(durationMinutes)} min`;
}

export function formatRouteProfileLabel(profile: RoadTravelProfile | null): string {
  if (profile === 'motorcycle') {
    return 'Motorcycle road route';
  }
  if (profile === 'driving') {
    return 'Road route estimate';
  }
  return 'Road route';
}

export function formatSnapshotTimestamp(iso: string | null): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (!Number.isFinite(parsed.getTime())) return null;
  try {
    return new Intl.DateTimeFormat('en-NG', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Africa/Lagos',
    }).format(parsed);
  } catch {
    return parsed.toISOString().slice(11, 16);
  }
}
