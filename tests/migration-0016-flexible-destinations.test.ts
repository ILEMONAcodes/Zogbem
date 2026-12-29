import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_PRICING_REFERENCE_RADIUS_M,
  estimateIndicativeFareGuidance,
  findNearestPricingReferenceLandmark,
  resolveDirectionalFareGuidance,
  type PricingReferenceLandmark,
} from '@/lib/marketplace/fares';
import { resolveActiveZoneForPoint, type ActiveZoneBoundary } from '@/lib/marketplace/geo';
import {
  projectRiderRequestPreAgreement,
  projectRiderRidePostAgreement,
  type RiderProjectionSource,
} from '@/lib/marketplace/projections';
import type {
  DirectionalRoutePriceRecord,
  DirectionalZonePriceRecord,
} from '@/types/database';

const ROOT = process.cwd();

function readSource(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

const ZONE_AKANBI_IV: ActiveZoneBoundary = {
  id: 'zone-akanbi-iv',
  code: 'akanbi_iv',
  name: 'Akanbi IV Service Zone',
  pilot_area_code: 'ilorin_akanbi_iv',
  is_active: true,
  boundary_geojson: {
    type: 'Polygon',
    coordinates: [
      [
        [4.60, 8.46],
        [4.66, 8.46],
        [4.66, 8.51],
        [4.60, 8.51],
        [4.60, 8.46],
      ],
    ],
  },
};

const ZONE_FATE: ActiveZoneBoundary = {
  id: 'zone-fate',
  code: 'fate_basin',
  name: 'Fate Basin Zone',
  pilot_area_code: 'ilorin_akanbi_iv',
  is_active: true,
  boundary_geojson: {
    type: 'Polygon',
    coordinates: [
      [
        [4.55, 8.48],
        [4.595, 8.48],
        [4.595, 8.52],
        [4.55, 8.52],
        [4.55, 8.48],
      ],
    ],
  },
};

const ZONE_INACTIVE_TANKE: ActiveZoneBoundary = {
  id: 'zone-inactive-legacy',
  code: 'legacy_inactive',
  name: 'Legacy Inactive Zone',
  pilot_area_code: 'ilorin_legacy',
  is_active: false,
  boundary_geojson: {
    type: 'Polygon',
    coordinates: [
      [
        [4.665, 8.46],
        [4.71, 8.46],
        [4.71, 8.51],
        [4.665, 8.51],
        [4.665, 8.46],
      ],
    ],
  },
};

const PRICING_LANDMARKS: PricingReferenceLandmark[] = [
  {
    id: 'lm-akanbi-gate',
    zone_id: ZONE_AKANBI_IV.id,
    name: 'Akanbi Junction Reference',
    latitude: 8.485,
    longitude: 4.625,
    is_verified: true,
    is_active: true,
  },
  {
    id: 'lm-fate-roundabout',
    zone_id: ZONE_FATE.id,
    name: 'Fate Roundabout Reference',
    latitude: 8.500,
    longitude: 4.575,
    is_verified: true,
    is_active: true,
  },
  {
    id: 'lm-unverified',
    zone_id: ZONE_AKANBI_IV.id,
    name: 'Unverified Candidate',
    latitude: 8.4851,
    longitude: 4.6251,
    is_verified: false,
    is_active: true,
  },
];

const ROUTE_PRICES: DirectionalRoutePriceRecord[] = [
  {
    id: 'rp-1',
    origin_landmark_id: 'lm-akanbi-gate',
    destination_landmark_id: 'lm-fate-roundabout',
    currency: 'NGN',
    min_fare_ngn: 300,
    recommended_fare_ngn: 400,
    max_fare_ngn: 550,
    is_active: true,
    updated_by_admin_id: 'admin-1',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
];

const ZONE_PRICES: DirectionalZonePriceRecord[] = [
  {
    id: 'zp-same',
    origin_zone_id: ZONE_AKANBI_IV.id,
    destination_zone_id: ZONE_AKANBI_IV.id,
    currency: 'NGN',
    min_fare_ngn: 200,
    recommended_fare_ngn: 250,
    max_fare_ngn: 350,
    is_active: true,
    updated_by_admin_id: 'admin-1',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
  {
    id: 'zp-akanbi-to-fate',
    origin_zone_id: ZONE_AKANBI_IV.id,
    destination_zone_id: ZONE_FATE.id,
    currency: 'NGN',
    min_fare_ngn: 350,
    recommended_fare_ngn: 450,
    max_fare_ngn: 600,
    is_active: true,
    updated_by_admin_id: 'admin-1',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
];

test('1. Pickup coordinates inside active zones pass while outside-zone and inactive-zone coordinates are rejected', () => {
  const zones = [ZONE_AKANBI_IV, ZONE_FATE, ZONE_INACTIVE_TANKE];

  const insideAkanbi = resolveActiveZoneForPoint(
    { latitude: 8.485, longitude: 4.625 },
    zones
  );
  assert.equal(insideAkanbi?.id, ZONE_AKANBI_IV.id);

  const outsideAll = resolveActiveZoneForPoint(
    { latitude: 8.42, longitude: 4.50 },
    zones
  );
  assert.equal(outsideAll, null);

  const insideInactiveOnly = resolveActiveZoneForPoint(
    { latitude: 8.485, longitude: 4.685 },
    zones
  );
  assert.equal(insideInactiveOnly, null);
});

test('2. Optional pickup landmark never bypasses active pickup-zone polygon validation or overwrites pickup coordinates', () => {
  const migration0016 = readSource(
    'supabase/migrations/0016_flexible_destinations_optional_landmarks.sql'
  );
  const requestsRoute = readSource('src/app/api/customer/requests/route.ts');
  const guidanceRoute = readSource('src/app/api/customer/fare-guidance/route.ts');

  // Migration 0016 evaluates coordinate branch FIRST whenever pickup coords are present,
  // and ALSO validates landmark coordinates against active zone polygon in landmark-only branch.
  const coordBranchIdx = migration0016.indexOf(
    'IF NEW.pickup_latitude IS NOT NULL OR NEW.pickup_longitude IS NOT NULL THEN'
  );
  const landmarkOnlyBranchIdx = migration0016.indexOf(
    '-- Landmark-only pickup (no separate pickup coordinates supplied):'
  );
  assert.ok(coordBranchIdx > 0, 'Coordinate-first pickup validation branch must exist');
  assert.ok(
    landmarkOnlyBranchIdx > coordBranchIdx,
    'Landmark-only branch must only run as ELSE when no separate pickup coordinates are supplied'
  );
  assert.match(
    migration0016,
    /Pickup coordinates do not fall inside the boundary polygon of the specified active pickup zone/
  );
  assert.match(
    migration0016,
    /Pickup landmark coordinates do not fall inside the boundary polygon of its active service zone/
  );

  // Customer request route must evaluate hasValidPickupCoords BEFORE landmark-only fallback
  // so an optional pickupLandmarkId never bypasses polygon checks or overwrites actual coords.
  assert.match(
    requestsRoute,
    /if \(hasValidPickupCoords\)\s*\{\s*pickupZone = resolveActiveZoneForPoint\([\s\S]*?\} else if \(pickupLmRes\.data\)\s*\{/
  );

  // Fare guidance route must also validate actual pickup coords first even when pickupLandmarkId is supplied
  assert.match(
    guidanceRoute,
    /if \(hasPickupCoords\)\s*\{[\s\S]*?resolvedPickupZone = resolveActiveZoneForPoint\([\s\S]*?\} else if \(pickupLandmarkRes\.data\)\s*\{/
  );
});

test('3. Pickup submission without landmarks (pickup_landmark_id = null) is fully supported', () => {
  const migration0016 = readSource(
    'supabase/migrations/0016_flexible_destinations_optional_landmarks.sql'
  );
  const requestsRoute = readSource('src/app/api/customer/requests/route.ts');

  assert.match(
    migration0016,
    /IF NEW\.pickup_landmark_id IS NULL\s+AND \(NEW\.pickup_latitude IS NULL OR NEW\.pickup_longitude IS NULL\) THEN/
  );
  assert.match(requestsRoute, /pickup_landmark_id: pickupLandmarkId/);
  assert.match(requestsRoute, /pickup_latitude: finalPickupLat/);
  assert.match(requestsRoute, /pickup_longitude: finalPickupLng/);
});

test('4. Destination pins inside active zones (same-zone and cross-zone) and outside active zones are all supported', () => {
  const activeZones = [ZONE_AKANBI_IV, ZONE_FATE];

  // Same-zone pin
  const sameZone = resolveActiveZoneForPoint(
    { latitude: 8.492, longitude: 4.635 },
    activeZones
  );
  assert.equal(sameZone?.id, ZONE_AKANBI_IV.id);

  // Different active zone pin
  const otherZone = resolveActiveZoneForPoint(
    { latitude: 8.501, longitude: 4.576 },
    activeZones
  );
  assert.equal(otherZone?.id, ZONE_FATE.id);

  // Outside all active zones -> null dropoff_zone_id (allowed)
  const outsideZone = resolveActiveZoneForPoint(
    { latitude: 8.545, longitude: 4.525 },
    activeZones
  );
  assert.equal(outsideZone, null);

  const migration0016 = readSource(
    'supabase/migrations/0016_flexible_destinations_optional_landmarks.sql'
  );
  assert.match(migration0016, /ALTER COLUMN dropoff_landmark_id DROP NOT NULL/);
  assert.match(migration0016, /ALTER COLUMN dropoff_zone_id DROP NOT NULL/);
  assert.match(
    migration0016,
    /Dropoff coordinates do not fall inside the boundary polygon of the specified active destination zone/
  );
});

test('5. Custom destination labels are accepted and take display precedence over optional landmark names', () => {
  const migration0016 = readSource(
    'supabase/migrations/0016_flexible_destinations_optional_landmarks.sql'
  );
  const riderViews = readSource('src/lib/marketplace/rider-views.ts');
  const customerViews = readSource('src/lib/marketplace/customer-views.ts');
  const requestsRoute = readSource('src/app/api/customer/requests/route.ts');

  // SQL RPC prioritizes actual dropoff_label BEFORE dl.name
  assert.match(
    migration0016,
    /COALESCE\(\s*NULLIF\(pg_catalog\.btrim\(rr\.dropoff_label\), ''\),\s*dl\.name,/
  );

  // Rider views & customer views prioritize dropoff_label BEFORE dropoffLm.name
  assert.match(
    riderViews,
    /\(r\.dropoff_label && r\.dropoff_label\.trim\(\)\) \|\|\s*dropoffLm\?\.name/
  );
  assert.match(
    riderViews,
    /\(row\.dropoff_label && row\.dropoff_label\.trim\(\)\) \|\|\s*\(row\.dropoff_landmark_name && row\.dropoff_landmark_name\.trim\(\)\)/
  );
  assert.match(
    customerViews,
    /\(r\.dropoff_label && r\.dropoff_label\.trim\(\)\) \|\|\s*dropoffLm\?\.name/
  );
  assert.match(
    customerViews,
    /\(ride\.dropoff_label && ride\.dropoff_label\.trim\(\)\) \|\|\s*dropoffLm\?\.name/
  );

  // Requests route preserves customer's actual dropoffLabel and actual dropoff coords
  assert.match(requestsRoute, /let finalDropoffLabel: string \| null = dropoffLabel;/);
  assert.match(
    requestsRoute,
    /let finalDropoffLat: number \| null = hasValidDropoffCoords\s*\? \(dropoffLatitude as number\)\s*: null;/
  );
});

test('6. Landmark-independent fare estimation uses nearby pricing references without mutating actual trip coordinates', () => {
  const actualPickup = { latitude: 8.4854, longitude: 4.6253 };
  const actualDropoff = { latitude: 8.5003, longitude: 4.5752 };

  // Nearest reference ignores unverified landmarks and finds the closest verified active one within radius
  const nearestOrigin = findNearestPricingReferenceLandmark({
    point: actualPickup,
    landmarks: PRICING_LANDMARKS,
    maxDistanceMeters: DEFAULT_PRICING_REFERENCE_RADIUS_M,
  });
  assert.equal(nearestOrigin?.landmark.id, 'lm-akanbi-gate');
  assert.ok(nearestOrigin && nearestOrigin.distanceMeters <= DEFAULT_PRICING_REFERENCE_RADIUS_M);

  // Landmark-independent estimation resolves directional route guidance via nearby pricing references
  const routeEstimate = estimateIndicativeFareGuidance({
    pickupPoint: actualPickup,
    dropoffPoint: actualDropoff,
    originLandmarkId: null,
    destinationLandmarkId: null,
    originZoneId: ZONE_AKANBI_IV.id,
    destinationZoneId: ZONE_FATE.id,
    landmarks: PRICING_LANDMARKS,
    routePrices: ROUTE_PRICES,
    zonePrices: ZONE_PRICES,
  });

  assert.equal(routeEstimate.source, 'directional_route');
  assert.equal(routeEstimate.minFareNgn, 300);
  assert.equal(routeEstimate.recommendedFareNgn, 400);
  assert.equal(routeEstimate.maxFareNgn, 550);
  assert.equal(routeEstimate.pricingReferenceOriginLandmarkId, 'lm-akanbi-gate');
  assert.equal(routeEstimate.pricingReferenceDestinationLandmarkId, 'lm-fate-roundabout');
  // Actual trip coordinates are completely untouched
  assert.deepEqual(actualPickup, { latitude: 8.4854, longitude: 4.6253 });
  assert.deepEqual(actualDropoff, { latitude: 8.5003, longitude: 4.5752 });

  // Directional strictness: reverse direction Fate -> Akanbi must NOT reuse Akanbi -> Fate route or zone price
  const reverseEstimate = estimateIndicativeFareGuidance({
    pickupPoint: actualDropoff,
    dropoffPoint: actualPickup,
    originLandmarkId: null,
    destinationLandmarkId: null,
    originZoneId: ZONE_FATE.id,
    destinationZoneId: ZONE_AKANBI_IV.id,
    landmarks: PRICING_LANDMARKS,
    routePrices: ROUTE_PRICES,
    zonePrices: ZONE_PRICES,
  });
  assert.equal(reverseEstimate.source, 'none');
  assert.equal(reverseEstimate.recommendedFareNgn, null);

  // Far-from-landmarks same-zone coordinates fall back cleanly to directional zone pricing
  const sameZoneEstimate = estimateIndicativeFareGuidance({
    pickupPoint: { latitude: 8.465, longitude: 4.655 },
    dropoffPoint: { latitude: 8.505, longitude: 4.605 },
    originLandmarkId: null,
    destinationLandmarkId: null,
    originZoneId: ZONE_AKANBI_IV.id,
    destinationZoneId: ZONE_AKANBI_IV.id,
    landmarks: PRICING_LANDMARKS,
    routePrices: ROUTE_PRICES,
    zonePrices: ZONE_PRICES,
  });
  assert.equal(sameZoneEstimate.source, 'directional_zone');
  assert.equal(sameZoneEstimate.recommendedFareNgn, 250);
  assert.equal(sameZoneEstimate.pricingReferenceOriginLandmarkId, null);
  assert.equal(sameZoneEstimate.pricingReferenceDestinationLandmarkId, null);
});

test('7. Missing directional fare guidance returns source=none and never blocks ride submission', () => {
  const missingGuidance = resolveDirectionalFareGuidance({
    originLandmarkId: null,
    destinationLandmarkId: null,
    originZoneId: ZONE_AKANBI_IV.id,
    destinationZoneId: null,
    routePrices: ROUTE_PRICES,
    zonePrices: ZONE_PRICES,
  });
  assert.equal(missingGuidance.source, 'none');
  assert.equal(missingGuidance.minFareNgn, null);
  assert.equal(missingGuidance.recommendedFareNgn, null);
  assert.equal(missingGuidance.maxFareNgn, null);

  const migration0016 = readSource(
    'supabase/migrations/0016_flexible_destinations_optional_landmarks.sql'
  );
  const guidanceRoute = readSource('src/app/api/customer/fare-guidance/route.ts');

  // Config updated to false and trigger never raises an exception on missing fare guidance
  assert.match(migration0016, /'require_fare_guidance_for_request',\s*'false'::jsonb/);
  assert.doesNotMatch(
    migration0016,
    /Directional fare guidance is required before submitting a ride request/
  );
  assert.match(guidanceRoute, /fareGuidanceRequired:\s*false/);
});

test('8. Riders receive accurate destination coordinates and labels pre- and post-agreement while pickup PII stays masked pre-agreement', () => {
  const sampleSource: RiderProjectionSource = {
    id: 'ride-custom-pin-1',
    status: 'open',
    matchedRiderId: null,
    pickupAreaLabel: 'Akanbi IV Service Zone area',
    pickupZoneName: 'Akanbi IV Service Zone',
    pickupLandmarkName: 'Secret Pickup Spot',
    pickupLatitude: 8.48765,
    pickupLongitude: 4.62345,
    pickupAccuracyMeters: 12,
    pickupNote: 'By the blue gate behind block C',
    dropoffLandmarkName: 'Custom Shop Near Unilorin Gate',
    dropoffZoneName: 'Outside active zone',
    dropoffLatitude: 8.53214,
    dropoffLongitude: 4.51892,
    dropoffNote: 'Opposite yellow pharmacy',
    proposedFareNgn: 700,
    agreedFareNgn: null,
    guidanceMinFareNgn: null,
    guidanceRecommendedFareNgn: null,
    guidanceMaxFareNgn: null,
    searchRadiusMeters: 1000,
    matchingStage: 1,
    expiresAt: '2026-12-30T12:00:00Z',
    createdAt: '2026-12-30T11:57:00Z',
    customerDisplayName: 'Adaeze Okafor',
    customerPhone: '+2348012345678',
    customerAgreedAt: null,
    riderAgreedAt: null,
    riderEnRouteAt: null,
    arrivedAt: null,
    tripStartedAt: null,
    completedAt: null,
    cancelledAt: null,
    cancellationReason: null,
  };

  // Pre-agreement view delivers accurate destination coordinates, label, zone, and note
  const preView = projectRiderRequestPreAgreement({
    source: sampleSource,
    approxDistanceKm: 1.24,
    myOffer: null,
    hasCounteroffered: false,
  });

  assert.equal(preView.dropoffLandmarkName, 'Custom Shop Near Unilorin Gate');
  assert.equal(preView.dropoffZoneName, 'Outside active zone');
  assert.equal(preView.dropoffLatitude, 8.53214);
  assert.equal(preView.dropoffLongitude, 4.51892);
  assert.equal(preView.dropoffNote, 'Opposite yellow pharmacy');

  // Pre-agreement view MUST NOT expose any exact pickup or customer PII
  const preKeys = Object.keys(preView);
  for (const forbidden of [
    'pickupLatitude',
    'pickupLongitude',
    'pickupAccuracyMeters',
    'pickupNote',
    'pickupLandmarkName',
    'customerDisplayName',
    'customerPhone',
  ]) {
    assert.equal(
      preKeys.includes(forbidden),
      false,
      `Pre-agreement rider view must never include ${forbidden}`
    );
  }

  // Post-agreement view unlocks exact pickup & customer details ONLY for matched rider
  assert.equal(
    projectRiderRidePostAgreement({
      source: { ...sampleSource, status: 'agreed', matchedRiderId: 'rider-1' },
      requestingRiderId: 'rider-other',
      hasSubmittedFeedback: false,
    }),
    null
  );

  const postView = projectRiderRidePostAgreement({
    source: { ...sampleSource, status: 'agreed', matchedRiderId: 'rider-1', agreedFareNgn: 700 },
    requestingRiderId: 'rider-1',
    hasSubmittedFeedback: false,
  });
  assert.ok(postView);
  assert.equal(postView.dropoffLatitude, 8.53214);
  assert.equal(postView.dropoffLongitude, 4.51892);
  assert.equal(postView.dropoffLandmarkName, 'Custom Shop Near Unilorin Gate');
  assert.equal(postView.pickupLatitude, 8.48765);
  assert.equal(postView.customerPhone, '+2348012345678');

  // Rider UI surfaces destination coordinates/pin and no longer claims every destination is a "Verified Destination"
  const riderNegotiation = readSource('src/components/rider/RiderRequestNegotiation.tsx');
  const riderTripOps = readSource('src/components/rider/RiderTripOperations.tsx');
  assert.doesNotMatch(riderNegotiation, /End · Verified Destination/);
  assert.match(riderNegotiation, /End · Destination/);
  assert.match(riderNegotiation, /ride\.dropoffLatitude/);
  assert.match(riderNegotiation, /pinLabel="Destination"/);
  assert.match(riderTripOps, /ride\.dropoffLatitude/);
  assert.match(riderTripOps, /JourneyRoutesPanel|pinLabel="Destination"/);
});

test('9. Migration 0016 enforces PostgreSQL compatibility, rerun safety, update immutability, and pre-agreement privacy', () => {
  const migration0016 = readSource(
    'supabase/migrations/0016_flexible_destinations_optional_landmarks.sql'
  );

  // Safe function recreation with DROP FUNCTION IF EXISTS and DOUBLE PRECISION distance_km
  assert.match(
    migration0016,
    /DROP FUNCTION IF EXISTS public\.get_rider_incoming_requests\(\);/
  );
  assert.match(migration0016, /distance_km DOUBLE PRECISION,/);
  assert.doesNotMatch(migration0016, /distance_km NUMERIC,/);
  assert.match(migration0016, /dropoff_latitude DOUBLE PRECISION,/);
  assert.match(migration0016, /dropoff_longitude DOUBLE PRECISION,/);
  assert.match(migration0016, /dropoff_label TEXT,/);
  assert.match(migration0016, /COALESCE\(rr\.dropoff_latitude, dl\.latitude\) AS dropoff_latitude/);
  assert.match(migration0016, /COALESCE\(rr\.dropoff_longitude, dl\.longitude\) AS dropoff_longitude/);

  // Approved-rider guard and strict grants preserved on RPC
  assert.match(migration0016, /IF v_uid IS NULL OR NOT app_private\.is_approved_rider\(\) THEN/);
  assert.match(
    migration0016,
    /REVOKE ALL ON FUNCTION public\.get_rider_incoming_requests\(\) FROM PUBLIC, anon;/
  );
  assert.match(
    migration0016,
    /GRANT EXECUTE ON FUNCTION public\.get_rider_incoming_requests\(\) TO authenticated, service_role;/
  );

  // Pre-agreement RPC MUST NOT select pickup coordinates, pickup note, pickup landmark, or customer info
  const rpcSection = migration0016.slice(
    migration0016.indexOf('CREATE OR REPLACE FUNCTION public.get_rider_incoming_requests()')
  );
  assert.doesNotMatch(rpcSection, /rr\.pickup_latitude/);
  assert.doesNotMatch(rpcSection, /rr\.pickup_longitude/);
  assert.doesNotMatch(rpcSection, /rr\.pickup_accuracy_m/);
  assert.doesNotMatch(rpcSection, /rr\.pickup_note/);
  assert.doesNotMatch(rpcSection, /rr\.pickup_landmark_id/);
  assert.doesNotMatch(rpcSection, /rr\.customer_id/);

  // Trigger functions remain SECURITY INVOKER with search_path = '' and NO private-only helper calls
  const validateSection = migration0016.slice(
    migration0016.indexOf('CREATE OR REPLACE FUNCTION app_private.validate_ride_request_insert()'),
    migration0016.indexOf('CREATE OR REPLACE FUNCTION app_private.guard_ride_requests_update()')
  );
  assert.match(validateSection, /SECURITY INVOKER/);
  assert.match(validateSection, /SET search_path = ''/);
  assert.doesNotMatch(validateSection, /app_private\.get_config_bool/);
  assert.doesNotMatch(validateSection, /app_private\.get_config_int/);

  // guard_ride_requests_update() protects dropoff_latitude, dropoff_longitude, and dropoff_label
  const guardSection = migration0016.slice(
    migration0016.indexOf('CREATE OR REPLACE FUNCTION app_private.guard_ride_requests_update()'),
    migration0016.indexOf('DROP FUNCTION IF EXISTS public.get_rider_incoming_requests();')
  );
  assert.match(guardSection, /SECURITY INVOKER/);
  assert.match(guardSection, /SET search_path = ''/);
  const dropoffLatMatches = guardSection.match(/NEW\.dropoff_latitude IS DISTINCT FROM OLD\.dropoff_latitude/g) ?? [];
  const dropoffLngMatches = guardSection.match(/NEW\.dropoff_longitude IS DISTINCT FROM OLD\.dropoff_longitude/g) ?? [];
  const dropoffLabelMatches = guardSection.match(/NEW\.dropoff_label IS DISTINCT FROM OLD\.dropoff_label/g) ?? [];
  assert.equal(dropoffLatMatches.length, 2, 'dropoff_latitude must be protected both post-agreement and on direct customer updates');
  assert.equal(dropoffLngMatches.length, 2, 'dropoff_longitude must be protected both post-agreement and on direct customer updates');
  assert.equal(dropoffLabelMatches.length, 2, 'dropoff_label must be protected both post-agreement and on direct customer updates');
});
