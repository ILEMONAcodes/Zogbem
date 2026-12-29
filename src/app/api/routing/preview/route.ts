import { NextResponse, type NextRequest } from 'next/server';
import { verifyMutationOrigin } from '@/lib/auth/csrf';
import { isValidCoordinatePair } from '@/lib/marketplace/geo';
import { calculateRoadRoute } from '@/lib/marketplace/routing';

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 40;
const ipHits = new Map<string, number[]>();

function isRateLimited(ipKey: string, nowMs: number): boolean {
  const existing = ipHits.get(ipKey) ?? [];
  const recent = existing.filter((ts) => nowMs - ts < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    ipHits.set(ipKey, recent);
    return true;
  }
  recent.push(nowMs);
  ipHits.set(ipKey, recent);

  if (ipHits.size > 1000) {
    const oldestKey = ipHits.keys().next().value;
    if (oldestKey) ipHits.delete(oldestKey);
  }
  return false;
}

function getClientIpKey(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return request.headers.get('x-real-ip')?.trim() || 'unknown';
}

/**
 * POST /api/routing/preview
 *
 * Calculates an actual road route (distance in km, indicative duration in
 * minutes, and Leaflet polyline geometry) between the customer's actual
 * selected pickup and destination coordinates BEFORE fare estimation.
 *
 * Strict separation of responsibilities:
 *   - Uses actual coordinates supplied by the customer (never substitutes
 *     landmarks and never fabricates straight-line distance).
 *   - Returns zero pricing or rider-location data.
 *   - Protects upstream routing credentials strictly on the server.
 */
export async function POST(request: NextRequest) {
  if (!verifyMutationOrigin(request)) {
    return NextResponse.json(
      { error: 'Invalid request origin.' },
      { status: 403 }
    );
  }

  const nowMs = Date.now();
  if (isRateLimited(getClientIpKey(request), nowMs)) {
    return NextResponse.json(
      { error: 'Too many route preview requests. Please wait a moment and try again.' },
      { status: 429, headers: { 'Cache-Control': 'no-store' } }
    );
  }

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
      { error: 'Invalid route preview request.' },
      { status: 400 }
    );
  }

  const input = body as Record<string, unknown>;
  const pickupLatitude =
    typeof input.pickupLatitude === 'number' ? input.pickupLatitude : NaN;
  const pickupLongitude =
    typeof input.pickupLongitude === 'number' ? input.pickupLongitude : NaN;
  const destinationLatitude =
    typeof input.destinationLatitude === 'number'
      ? input.destinationLatitude
      : NaN;
  const destinationLongitude =
    typeof input.destinationLongitude === 'number'
      ? input.destinationLongitude
      : NaN;

  if (
    !isValidCoordinatePair(pickupLatitude, pickupLongitude) ||
    !isValidCoordinatePair(destinationLatitude, destinationLongitude)
  ) {
    return NextResponse.json(
      {
        error:
          'Valid pickup and destination map coordinates are required to preview a road route.',
      },
      { status: 400 }
    );
  }

  const route = await calculateRoadRoute(
    { latitude: pickupLatitude, longitude: pickupLongitude },
    { latitude: destinationLatitude, longitude: destinationLongitude },
    { nowMs }
  );

  return NextResponse.json(
    {
      route,
      origin: { latitude: pickupLatitude, longitude: pickupLongitude },
      destination: {
        latitude: destinationLatitude,
        longitude: destinationLongitude,
      },
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}
