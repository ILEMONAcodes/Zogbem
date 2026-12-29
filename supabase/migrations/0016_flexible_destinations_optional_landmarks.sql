-- =============================================================================
-- Migration 0016: Flexible Destinations, Optional Pricing Landmarks &
--                 Strict Active-Zone Pickup Boundary Enforcement
-- =============================================================================
-- Architectural & operational rules enforced by this migration:
--   1. Actual journey endpoints vs. optional pricing-reference landmarks:
--      - `pickup_latitude`/`pickup_longitude` store the customer's actual pickup
--        point; `dropoff_latitude`/`dropoff_longitude`/`dropoff_label` store the
--        customer's actual destination point and label.
--      - `pickup_landmark_id` and `dropoff_landmark_id` are OPTIONAL verified
--        geographical pricing/place references. They are never mandatory journey
--        endpoints and must never overwrite actual trip coordinates or bypass
--        active service-zone boundary checks.
--   2. Strict active-zone pickup validation:
--      - Whenever actual pickup coordinates are provided, they are ALWAYS
--        validated against the authoritative `boundary_geojson` polygon of the
--        active `pickup_zone_id`, even if an optional `pickup_landmark_id` is
--        also supplied.
--      - When only a `pickup_landmark_id` is provided without separate pickup
--        coordinates, the landmark must be verified, active, and itself lie
--        inside its active zone's `boundary_geojson` polygon.
--   3. Flexible destinations anywhere:
--      - Customers may specify a map pin (inside the same active zone, another
--        active zone, or anywhere outside active service zones), an active
--        service zone area, a custom destination label, or an optional verified
--        landmark.
--      - When dropoff coordinates AND a `dropoff_zone_id` are both provided, the
--        dropoff coordinates are verified to fall inside that active zone's
--        polygon; outside-zone pins use `dropoff_zone_id = NULL`.
--   4. Indicative-only directional fare guidance:
--      - Directional route prices (landmark -> landmark) and directional zone
--        prices (zone -> zone, including same-zone) populate indicative guidance
--        when available, and missing fare guidance NEVER blocks submission.
--   5. Post-agreement & direct-client immutability (`guard_ride_requests_update`):
--      - Protects the new `dropoff_latitude`, `dropoff_longitude`, and
--        `dropoff_label` columns from unauthorized direct customer edits and
--        locks them once mutual fare agreement is reached.
--   6. Accurate rider destination delivery & pre-agreement privacy
--      (`get_rider_incoming_requests`):
--      - Safely recreates the function (`DROP FUNCTION IF EXISTS` first because
--        the OUT row signature adds `dropoff_latitude`, `dropoff_longitude`, and
--        `dropoff_label` while preserving `distance_km DOUBLE PRECISION`).
--      - Delivers actual destination coordinates and actual destination label
--        prioritized ahead of optional landmark names, while strictly withholding
--        exact pickup coordinates, pickup accuracy, pickup note, pickup landmark,
--        and customer identity/contact before mutual agreement.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Relax dropoff columns on public.ride_requests and add actual destination
--    coordinates and label columns (idempotent & rerun-safe)
-- -----------------------------------------------------------------------------

ALTER TABLE public.ride_requests
  ALTER COLUMN dropoff_landmark_id DROP NOT NULL,
  ALTER COLUMN dropoff_zone_id DROP NOT NULL;

ALTER TABLE public.ride_requests
  ADD COLUMN IF NOT EXISTS dropoff_latitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS dropoff_longitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS dropoff_label TEXT;

COMMENT ON COLUMN public.ride_requests.pickup_landmark_id IS
  'Optional verified pricing/place reference landmark near pickup. Never mandatory and never overrides actual pickup_latitude/pickup_longitude or active-zone polygon checks.';
COMMENT ON COLUMN public.ride_requests.dropoff_landmark_id IS
  'Optional verified pricing/place reference landmark near destination. Never mandatory and never replaces actual dropoff_latitude/dropoff_longitude or dropoff_label.';
COMMENT ON COLUMN public.ride_requests.dropoff_latitude IS
  'Actual customer-selected destination latitude (WGS84). May lie inside or outside active service zones.';
COMMENT ON COLUMN public.ride_requests.dropoff_longitude IS
  'Actual customer-selected destination longitude (WGS84). May lie inside or outside active service zones.';
COMMENT ON COLUMN public.ride_requests.dropoff_label IS
  'Actual customer-facing destination label (custom place name, map-pin summary, zone name, or recognized location). Takes display precedence over optional dropoff_landmark_id.';

DO $$ BEGIN
  ALTER TABLE public.ride_requests
    ADD CONSTRAINT chk_ride_dropoff_label_length CHECK (
      dropoff_label IS NULL OR pg_catalog.char_length(dropoff_label) <= 160
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE public.ride_requests
  DROP CONSTRAINT IF EXISTS chk_ride_distinct_landmarks;

DO $$ BEGIN
  ALTER TABLE public.ride_requests
    ADD CONSTRAINT chk_ride_distinct_landmarks CHECK (
      pickup_landmark_id IS NULL
      OR dropoff_landmark_id IS NULL
      OR pickup_landmark_id <> dropoff_landmark_id
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE public.ride_requests
    ADD CONSTRAINT chk_ride_dropoff_location_present CHECK (
      dropoff_landmark_id IS NOT NULL
      OR dropoff_zone_id IS NOT NULL
      OR (dropoff_latitude IS NOT NULL AND dropoff_longitude IS NOT NULL)
      OR (dropoff_label IS NOT NULL AND pg_catalog.btrim(dropoff_label) <> '')
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE public.ride_requests
    ADD CONSTRAINT chk_ride_dropoff_coords_valid CHECK (
      (dropoff_latitude IS NULL AND dropoff_longitude IS NULL)
      OR (
        dropoff_latitude IS NOT NULL
        AND dropoff_longitude IS NOT NULL
        AND dropoff_latitude <> 'NaN'::DOUBLE PRECISION
        AND dropoff_longitude <> 'NaN'::DOUBLE PRECISION
        AND dropoff_latitude >= -90 AND dropoff_latitude <= 90
        AND dropoff_longitude >= -180 AND dropoff_longitude <= 180
      )
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Align operational config default: directional fare guidance is indicative only
-- and a missing fare-guidance record must never block ride-request submission.
INSERT INTO public.app_config (key, value, description, is_public)
VALUES (
  'require_fare_guidance_for_request',
  'false'::jsonb,
  'Fare guidance is indicative only; missing directional fare guidance must not prevent ride-request submission.',
  TRUE
)
ON CONFLICT (key) DO UPDATE
SET value = 'false'::jsonb,
    description = EXCLUDED.description;

-- -----------------------------------------------------------------------------
-- 2. Strengthen app_private.validate_ride_request_insert() (SECURITY INVOKER)
--    - Calls ONLY helpers granted EXECUTE to authenticated in Migrations 0009 & 0015:
--        * app_private.is_valid_coordinate_pair(DOUBLE PRECISION, DOUBLE PRECISION)
--        * app_private.is_point_in_geojson_polygon(DOUBLE PRECISION, DOUBLE PRECISION, JSONB)
--        * app_private.get_ride_request_insert_policy()
--        * app_private.is_privileged_or_admin()
--    - Pickup coordinates ALWAYS validated against active pickup zone polygon,
--      even when an optional pickup_landmark_id reference is also supplied.
--    - Destinations anywhere (inside same zone, another zone, outside active zones,
--      map pins, custom labels, or optional verified landmarks) are permitted.
--    - Missing directional fare guidance never blocks ride-request creation.
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.validate_ride_request_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_now TIMESTAMPTZ := pg_catalog.now();
  v_pickup_zone_id UUID;
  v_pickup_pilot_area TEXT;
  v_pickup_boundary JSONB;
  v_pickup_lm_lat DOUBLE PRECISION;
  v_pickup_lm_lng DOUBLE PRECISION;
  v_pickup_lm_pilot_area TEXT;
  v_dropoff_zone_id UUID := NULL;
  v_dropoff_boundary JSONB := NULL;
  v_min_fare INTEGER := NULL;
  v_rec_fare INTEGER := NULL;
  v_max_fare INTEGER := NULL;
  v_guidance_found BOOLEAN := FALSE;
  v_expiry_seconds INTEGER := 180;
BEGIN
  IF NEW.vehicle_type IS DISTINCT FROM 'okada' THEN
    RAISE EXCEPTION 'Phase 1 ride requests support okada only.'
      USING ERRCODE = '22023';
  END IF;

  IF NEW.pickup_landmark_id IS NULL
     AND (NEW.pickup_latitude IS NULL OR NEW.pickup_longitude IS NULL) THEN
    RAISE EXCEPTION 'Either pickup GPS/map coordinates or a verified pickup location is required.'
      USING ERRCODE = '22023';
  END IF;

  IF NEW.dropoff_landmark_id IS NULL
     AND NEW.dropoff_zone_id IS NULL
     AND (NEW.dropoff_latitude IS NULL OR NEW.dropoff_longitude IS NULL)
     AND NULLIF(pg_catalog.btrim(COALESCE(NEW.dropoff_label, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Provide a destination pin, service zone, landmark, or destination name.'
      USING ERRCODE = '22023';
  END IF;

  IF NEW.pickup_landmark_id IS NOT NULL
     AND NEW.dropoff_landmark_id IS NOT NULL
     AND NEW.pickup_landmark_id IS NOT DISTINCT FROM NEW.dropoff_landmark_id THEN
    RAISE EXCEPTION 'Pickup and dropoff reference landmarks must be distinct.'
      USING ERRCODE = '22023';
  END IF;

  IF NEW.proposed_fare_ngn IS NULL OR NEW.proposed_fare_ngn <= 0 THEN
    RAISE EXCEPTION 'Proposed fare must be a positive whole-naira amount.'
      USING ERRCODE = '22023';
  END IF;

  -- Validate optional dropoff coordinates whenever either coordinate is supplied
  IF (NEW.dropoff_latitude IS NOT NULL OR NEW.dropoff_longitude IS NOT NULL)
     AND NOT app_private.is_valid_coordinate_pair(NEW.dropoff_latitude, NEW.dropoff_longitude) THEN
    RAISE EXCEPTION 'Dropoff coordinates must be finite and within valid geographic bounds.'
      USING ERRCODE = '22023';
  END IF;

  -- ---------------------------------------------------------------------------
  -- Pickup validation:
  --   Whenever actual pickup coordinates are provided, ALWAYS validate that
  --   they fall inside the authoritative boundary polygon of an active pickup
  --   zone — an optional pickup_landmark_id reference NEVER bypasses this check.
  -- ---------------------------------------------------------------------------
  IF NEW.pickup_latitude IS NOT NULL OR NEW.pickup_longitude IS NOT NULL THEN
    IF NOT app_private.is_valid_coordinate_pair(NEW.pickup_latitude, NEW.pickup_longitude) THEN
      RAISE EXCEPTION 'Coordinate-based pickup requires valid finite latitude and longitude coordinates.'
        USING ERRCODE = '22023';
    END IF;

    IF NEW.pickup_zone_id IS NULL THEN
      RAISE EXCEPTION 'Coordinate-based pickup must reference an active pickup zone.'
        USING ERRCODE = '22023';
    END IF;

    SELECT z.id, z.pilot_area_code, z.boundary_geojson
    INTO v_pickup_zone_id, v_pickup_pilot_area, v_pickup_boundary
    FROM public.zones z
    WHERE z.id = NEW.pickup_zone_id
      AND z.is_active = TRUE;

    IF NOT FOUND OR v_pickup_boundary IS NULL THEN
      RAISE EXCEPTION 'Coordinate-based pickup must belong to an active service zone with a defined boundary polygon.'
        USING ERRCODE = '22023';
    END IF;

    IF NOT app_private.is_point_in_geojson_polygon(
      NEW.pickup_latitude,
      NEW.pickup_longitude,
      v_pickup_boundary
    ) THEN
      RAISE EXCEPTION 'Pickup coordinates do not fall inside the boundary polygon of the specified active pickup zone.'
        USING ERRCODE = '22023';
    END IF;

    -- If an optional pricing/place reference landmark was also supplied,
    -- validate it is verified, active, and in the same active pilot area,
    -- without altering the authoritative coordinate-derived pickup zone.
    IF NEW.pickup_landmark_id IS NOT NULL THEN
      SELECT z.pilot_area_code
      INTO v_pickup_lm_pilot_area
      FROM public.landmarks l
      INNER JOIN public.zones z ON z.id = l.zone_id
      WHERE l.id = NEW.pickup_landmark_id
        AND l.is_verified = TRUE
        AND l.is_active = TRUE
        AND z.is_active = TRUE;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Optional pickup landmark reference must be an active, administrator-verified landmark in an active zone.'
          USING ERRCODE = '22023';
      END IF;

      IF v_pickup_lm_pilot_area IS DISTINCT FROM v_pickup_pilot_area THEN
        RAISE EXCEPTION 'Optional pickup landmark reference must belong to the same pilot area as the pickup zone.'
          USING ERRCODE = '22023';
      END IF;
    END IF;
  ELSE
    -- Landmark-only pickup (no separate pickup coordinates supplied):
    -- Verify the landmark is verified, active, inside an active zone with a
    -- boundary polygon, AND that the landmark's own coordinates fall inside that
    -- active zone boundary polygon.
    SELECT l.zone_id, l.latitude, l.longitude, z.pilot_area_code, z.boundary_geojson
    INTO v_pickup_zone_id, v_pickup_lm_lat, v_pickup_lm_lng, v_pickup_pilot_area, v_pickup_boundary
    FROM public.landmarks l
    INNER JOIN public.zones z ON z.id = l.zone_id
    WHERE l.id = NEW.pickup_landmark_id
      AND l.is_verified = TRUE
      AND l.is_active = TRUE
      AND z.is_active = TRUE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Pickup landmark must be an active, administrator-verified landmark in an active zone.'
        USING ERRCODE = '22023';
    END IF;

    IF v_pickup_boundary IS NULL
       OR NOT app_private.is_point_in_geojson_polygon(
         v_pickup_lm_lat,
         v_pickup_lm_lng,
         v_pickup_boundary
       ) THEN
      RAISE EXCEPTION 'Pickup landmark coordinates do not fall inside the boundary polygon of its active service zone.'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  -- ---------------------------------------------------------------------------
  -- Destination validation (flexible anywhere; landmarks are optional):
  --   - Actual destination coordinates may lie inside an active zone or outside
  --     all active zones (`dropoff_zone_id = NULL`).
  --   - When optional `dropoff_landmark_id` is supplied, verify it is verified
  --     and active without overriding actual destination coordinates.
  --   - When `dropoff_zone_id` is supplied alongside actual destination
  --     coordinates, verify those coordinates fall inside that active zone.
  -- ---------------------------------------------------------------------------
  IF NEW.dropoff_landmark_id IS NOT NULL THEN
    SELECT CASE WHEN z.is_active THEN l.zone_id ELSE NULL END
    INTO v_dropoff_zone_id
    FROM public.landmarks l
    LEFT JOIN public.zones z ON z.id = l.zone_id
    WHERE l.id = NEW.dropoff_landmark_id
      AND l.is_verified = TRUE
      AND l.is_active = TRUE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected destination landmark is not verified and active.'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  IF NEW.dropoff_latitude IS NOT NULL AND NEW.dropoff_longitude IS NOT NULL THEN
    -- Actual destination coordinates govern zone membership (outside active zones => NULL)
    IF NEW.dropoff_zone_id IS NOT NULL THEN
      SELECT z.id, z.boundary_geojson
      INTO v_dropoff_zone_id, v_dropoff_boundary
      FROM public.zones z
      WHERE z.id = NEW.dropoff_zone_id
        AND z.is_active = TRUE;

      IF NOT FOUND OR v_dropoff_boundary IS NULL THEN
        RAISE EXCEPTION 'Selected destination zone is not an active service zone with a defined boundary polygon.'
          USING ERRCODE = '22023';
      END IF;

      IF NOT app_private.is_point_in_geojson_polygon(
        NEW.dropoff_latitude,
        NEW.dropoff_longitude,
        v_dropoff_boundary
      ) THEN
        RAISE EXCEPTION 'Dropoff coordinates do not fall inside the boundary polygon of the specified active destination zone.'
          USING ERRCODE = '22023';
      END IF;
    ELSE
      v_dropoff_zone_id := NULL;
    END IF;
  ELSIF NEW.dropoff_landmark_id IS NULL THEN
    IF NEW.dropoff_zone_id IS NOT NULL THEN
      SELECT z.id
      INTO v_dropoff_zone_id
      FROM public.zones z
      WHERE z.id = NEW.dropoff_zone_id
        AND z.is_active = TRUE;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Selected destination zone is not active.'
          USING ERRCODE = '22023';
      END IF;
    ELSE
      v_dropoff_zone_id := NULL;
    END IF;
  END IF;

  IF NEW.pickup_zone_id IS DISTINCT FROM v_pickup_zone_id
     OR NEW.dropoff_zone_id IS DISTINCT FROM v_dropoff_zone_id
     OR NEW.pilot_area_code IS DISTINCT FROM v_pickup_pilot_area THEN
    RAISE EXCEPTION 'Supplied zones or pilot area do not match the authoritative service zone records.'
      USING ERRCODE = '22023';
  END IF;

  -- Indicative directional fare guidance lookup (optional; missing guidance never blocks):
  --   1) Directional route price when both optional reference landmarks are supplied
  --   2) Directional zone price fallback when destination lies in an active zone
  --      (including same-zone pairs pickup_zone -> pickup_zone)
  --   3) NULL when no directional fare guide is published
  IF NEW.pickup_landmark_id IS NOT NULL AND NEW.dropoff_landmark_id IS NOT NULL THEN
    BEGIN
      SELECT drp.min_fare_ngn, drp.recommended_fare_ngn, drp.max_fare_ngn
      INTO STRICT v_min_fare, v_rec_fare, v_max_fare
      FROM public.directional_route_prices drp
      WHERE drp.origin_landmark_id = NEW.pickup_landmark_id
        AND drp.destination_landmark_id = NEW.dropoff_landmark_id
        AND drp.is_active = TRUE;

      v_guidance_found := TRUE;
    EXCEPTION
      WHEN NO_DATA_FOUND THEN
        v_guidance_found := FALSE;
      WHEN TOO_MANY_ROWS THEN
        RAISE EXCEPTION 'Duplicate active directional route fare guidance detected for landmark pair.'
          USING ERRCODE = '21000';
    END;
  END IF;

  IF NOT v_guidance_found AND v_dropoff_zone_id IS NOT NULL THEN
    BEGIN
      SELECT dzp.min_fare_ngn, dzp.recommended_fare_ngn, dzp.max_fare_ngn
      INTO STRICT v_min_fare, v_rec_fare, v_max_fare
      FROM public.directional_zone_prices dzp
      WHERE dzp.origin_zone_id = v_pickup_zone_id
        AND dzp.destination_zone_id = v_dropoff_zone_id
        AND dzp.is_active = TRUE;

      v_guidance_found := TRUE;
    EXCEPTION
      WHEN NO_DATA_FOUND THEN
        v_min_fare := NULL;
        v_rec_fare := NULL;
        v_max_fare := NULL;
        v_guidance_found := FALSE;
      WHEN TOO_MANY_ROWS THEN
        RAISE EXCEPTION 'Duplicate active directional zone fare guidance detected for zone pair.'
          USING ERRCODE = '21000';
    END;
  END IF;

  -- Read request expiry window via narrow SECURITY DEFINER policy helper
  SELECT p.request_expiry_seconds
  INTO v_expiry_seconds
  FROM app_private.get_ride_request_insert_policy() p;

  v_expiry_seconds := COALESCE(v_expiry_seconds, 180);

  IF NOT app_private.is_privileged_or_admin() THEN
    NEW.guidance_min_fare_ngn := v_min_fare;
    NEW.guidance_recommended_fare_ngn := v_rec_fare;
    NEW.guidance_max_fare_ngn := v_max_fare;

    IF NEW.status IS NULL
       OR NEW.status NOT IN ('draft'::public.ride_request_status, 'open'::public.ride_request_status) THEN
      RAISE EXCEPTION 'New ride requests must start in draft or open status.'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.matched_rider_id IS NOT NULL
       OR NEW.agreed_fare_ngn IS NOT NULL
       OR NEW.customer_agreed_at IS NOT NULL
       OR NEW.rider_agreed_at IS NOT NULL
       OR NEW.cancelled_by_role IS NOT NULL
       OR NEW.cancellation_reason IS NOT NULL
       OR NEW.rider_en_route_at IS NOT NULL
       OR NEW.arrived_at IS NOT NULL
       OR NEW.trip_started_at IS NOT NULL
       OR NEW.completed_at IS NOT NULL
       OR NEW.cancelled_at IS NOT NULL
       OR NEW.expired_at IS NOT NULL THEN
      RAISE EXCEPTION 'Protected match, agreement, lifecycle, or cancellation fields cannot be supplied on creation.'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.expires_at IS NULL
       OR NEW.expires_at <= v_now
       OR NEW.expires_at > v_now + GREATEST(INTERVAL '5 minutes', pg_catalog.make_interval(secs => v_expiry_seconds + 60)) THEN
      RAISE EXCEPTION 'Ride request expiry exceeds the configured operational request window.'
        USING ERRCODE = '22023';
    END IF;
  ELSE
    IF NEW.guidance_min_fare_ngn IS NULL
       AND NEW.guidance_recommended_fare_ngn IS NULL
       AND NEW.guidance_max_fare_ngn IS NULL THEN
      NEW.guidance_min_fare_ngn := v_min_fare;
      NEW.guidance_recommended_fare_ngn := v_rec_fare;
      NEW.guidance_max_fare_ngn := v_max_fare;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.validate_ride_request_insert() FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Update app_private.guard_ride_requests_update() (SECURITY INVOKER)
--    Preserves all Migration 0013 lifecycle, immutability, and customer-edit
--    guards AND adds dropoff_latitude, dropoff_longitude, and dropoff_label to
--    both post-agreement immutability and direct customer UPDATE protection.
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.guard_ride_requests_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_valid_transition BOOLEAN := FALSE;
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
     OR NEW.vehicle_type IS DISTINCT FROM OLD.vehicle_type
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Core ride request identity fields cannot be modified.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status IN (
      'completed'::public.ride_request_status,
      'cancelled'::public.ride_request_status,
      'expired'::public.ride_request_status
    ) THEN
      RAISE EXCEPTION 'Terminal ride request state (%) cannot transition to %.', OLD.status, NEW.status
        USING ERRCODE = '22023';
    END IF;

    v_valid_transition := (
      (OLD.status = 'draft'::public.ride_request_status
        AND NEW.status IN ('open'::public.ride_request_status, 'cancelled'::public.ride_request_status))
      OR (OLD.status = 'open'::public.ride_request_status
        AND NEW.status IN (
          'negotiating'::public.ride_request_status,
          'agreed'::public.ride_request_status,
          'cancelled'::public.ride_request_status,
          'expired'::public.ride_request_status
        ))
      OR (OLD.status = 'negotiating'::public.ride_request_status
        AND NEW.status IN (
          'open'::public.ride_request_status,
          'agreed'::public.ride_request_status,
          'cancelled'::public.ride_request_status,
          'expired'::public.ride_request_status
        ))
      OR (OLD.status = 'agreed'::public.ride_request_status
        AND NEW.status IN (
          'rider_en_route'::public.ride_request_status,
          'cancelled'::public.ride_request_status,
          'expired'::public.ride_request_status
        ))
      OR (OLD.status = 'rider_en_route'::public.ride_request_status
        AND NEW.status IN (
          'in_progress'::public.ride_request_status,
          'cancelled'::public.ride_request_status,
          'expired'::public.ride_request_status
        ))
      OR (OLD.status = 'in_progress'::public.ride_request_status
        AND NEW.status IN (
          'completed'::public.ride_request_status,
          'cancelled'::public.ride_request_status,
          'expired'::public.ride_request_status
        ))
    );

    IF NOT v_valid_transition THEN
      RAISE EXCEPTION 'Invalid ride request status transition from % to %.', OLD.status, NEW.status
        USING ERRCODE = '22023';
    END IF;

    -- Starting a trip requires arrival at pickup to be recorded first
    IF NEW.status = 'in_progress'::public.ride_request_status
       AND NEW.arrived_at IS NULL THEN
      RAISE EXCEPTION 'Trip cannot start before rider arrival at pickup is recorded.'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  -- Once mutually agreed, trip terms, pickup coordinates, and destination details are immutable
  IF OLD.status IN (
    'agreed'::public.ride_request_status,
    'rider_en_route'::public.ride_request_status,
    'in_progress'::public.ride_request_status,
    'completed'::public.ride_request_status
  ) THEN
    IF NEW.pickup_landmark_id IS DISTINCT FROM OLD.pickup_landmark_id
       OR NEW.dropoff_landmark_id IS DISTINCT FROM OLD.dropoff_landmark_id
       OR NEW.pickup_zone_id IS DISTINCT FROM OLD.pickup_zone_id
       OR NEW.dropoff_zone_id IS DISTINCT FROM OLD.dropoff_zone_id
       OR NEW.pickup_latitude IS DISTINCT FROM OLD.pickup_latitude
       OR NEW.pickup_longitude IS DISTINCT FROM OLD.pickup_longitude
       OR NEW.pickup_accuracy_m IS DISTINCT FROM OLD.pickup_accuracy_m
       OR NEW.pickup_area_label IS DISTINCT FROM OLD.pickup_area_label
       OR NEW.dropoff_latitude IS DISTINCT FROM OLD.dropoff_latitude
       OR NEW.dropoff_longitude IS DISTINCT FROM OLD.dropoff_longitude
       OR NEW.dropoff_label IS DISTINCT FROM OLD.dropoff_label
       OR NEW.pilot_area_code IS DISTINCT FROM OLD.pilot_area_code
       OR NEW.proposed_fare_ngn IS DISTINCT FROM OLD.proposed_fare_ngn
       OR NEW.guidance_min_fare_ngn IS DISTINCT FROM OLD.guidance_min_fare_ngn
       OR NEW.guidance_recommended_fare_ngn IS DISTINCT FROM OLD.guidance_recommended_fare_ngn
       OR NEW.guidance_max_fare_ngn IS DISTINCT FROM OLD.guidance_max_fare_ngn
       OR NEW.matched_rider_id IS DISTINCT FROM OLD.matched_rider_id
       OR NEW.agreed_fare_ngn IS DISTINCT FROM OLD.agreed_fare_ngn
       OR NEW.customer_agreed_at IS DISTINCT FROM OLD.customer_agreed_at
       OR NEW.rider_agreed_at IS DISTINCT FROM OLD.rider_agreed_at THEN
      RAISE EXCEPTION 'Agreed ride terms, pickup/destination coordinates, and mutual agreement timestamps are immutable.'
        USING ERRCODE = '42501';
    END IF;

    IF OLD.arrived_at IS NOT NULL AND NEW.arrived_at IS DISTINCT FROM OLD.arrived_at THEN
      RAISE EXCEPTION 'Arrival timestamp cannot be altered once recorded.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Trusted DB/admin/RPC contexts pass after universal invariants
  IF app_private.is_privileged_or_admin() THEN
    RETURN NEW;
  END IF;

  -- Direct customer UPDATE restrictions
  IF NEW.pilot_area_code IS DISTINCT FROM OLD.pilot_area_code
     OR NEW.pickup_landmark_id IS DISTINCT FROM OLD.pickup_landmark_id
     OR NEW.dropoff_landmark_id IS DISTINCT FROM OLD.dropoff_landmark_id
     OR NEW.pickup_zone_id IS DISTINCT FROM OLD.pickup_zone_id
     OR NEW.dropoff_zone_id IS DISTINCT FROM OLD.dropoff_zone_id
     OR NEW.pickup_latitude IS DISTINCT FROM OLD.pickup_latitude
     OR NEW.pickup_longitude IS DISTINCT FROM OLD.pickup_longitude
     OR NEW.pickup_accuracy_m IS DISTINCT FROM OLD.pickup_accuracy_m
     OR NEW.pickup_area_label IS DISTINCT FROM OLD.pickup_area_label
     OR NEW.dropoff_latitude IS DISTINCT FROM OLD.dropoff_latitude
     OR NEW.dropoff_longitude IS DISTINCT FROM OLD.dropoff_longitude
     OR NEW.dropoff_label IS DISTINCT FROM OLD.dropoff_label
     OR NEW.guidance_min_fare_ngn IS DISTINCT FROM OLD.guidance_min_fare_ngn
     OR NEW.guidance_recommended_fare_ngn IS DISTINCT FROM OLD.guidance_recommended_fare_ngn
     OR NEW.guidance_max_fare_ngn IS DISTINCT FROM OLD.guidance_max_fare_ngn
     OR NEW.agreed_fare_ngn IS DISTINCT FROM OLD.agreed_fare_ngn
     OR NEW.matched_rider_id IS DISTINCT FROM OLD.matched_rider_id
     OR NEW.customer_agreed_at IS DISTINCT FROM OLD.customer_agreed_at
     OR NEW.rider_agreed_at IS DISTINCT FROM OLD.rider_agreed_at
     OR NEW.search_radius_m IS DISTINCT FROM OLD.search_radius_m
     OR NEW.matching_stage IS DISTINCT FROM OLD.matching_stage
     OR NEW.last_dispatched_at IS DISTINCT FROM OLD.last_dispatched_at
     OR NEW.rider_en_route_at IS DISTINCT FROM OLD.rider_en_route_at
     OR NEW.arrived_at IS DISTINCT FROM OLD.arrived_at
     OR NEW.trip_started_at IS DISTINCT FROM OLD.trip_started_at
     OR NEW.completed_at IS DISTINCT FROM OLD.completed_at
     OR NEW.expired_at IS DISTINCT FROM OLD.expired_at
     OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
    RAISE EXCEPTION 'Customers cannot directly modify protected ride request fields.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.proposed_fare_ngn IS DISTINCT FROM OLD.proposed_fare_ngn
     AND OLD.status <> 'draft'::public.ride_request_status THEN
    RAISE EXCEPTION 'Proposed fare cannot be modified after the request is published.'
      USING ERRCODE = '42501';
  END IF;

  IF (NEW.pickup_note IS DISTINCT FROM OLD.pickup_note
      OR NEW.dropoff_note IS DISTINCT FROM OLD.dropoff_note)
     AND OLD.status NOT IN ('draft'::public.ride_request_status, 'open'::public.ride_request_status) THEN
    RAISE EXCEPTION 'Ride notes cannot be modified after negotiation begins.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status = 'draft'::public.ride_request_status
       AND NEW.status = 'open'::public.ride_request_status THEN
      IF NEW.cancelled_by_role IS NOT NULL OR NEW.cancellation_reason IS NOT NULL THEN
        RAISE EXCEPTION 'Opening a draft request cannot set cancellation fields.'
          USING ERRCODE = '42501';
      END IF;
    ELSIF NEW.status = 'cancelled'::public.ride_request_status
          AND OLD.status IN (
            'draft'::public.ride_request_status,
            'open'::public.ride_request_status,
            'negotiating'::public.ride_request_status,
            'agreed'::public.ride_request_status,
            'rider_en_route'::public.ride_request_status
          ) THEN
      IF NEW.cancelled_by_role IS DISTINCT FROM 'customer'::public.app_role THEN
        RAISE EXCEPTION 'Customer cancellations must attribute cancelled_by_role = customer.'
          USING ERRCODE = '42501';
      END IF;
      NEW.cancelled_at := COALESCE(NEW.cancelled_at, pg_catalog.now());
    ELSE
      RAISE EXCEPTION 'Customers cannot directly transition ride requests to %.', NEW.status
        USING ERRCODE = '42501';
    END IF;
  ELSE
    IF NEW.cancelled_by_role IS DISTINCT FROM OLD.cancelled_by_role
       OR NEW.cancellation_reason IS DISTINCT FROM OLD.cancellation_reason
       OR NEW.cancelled_at IS DISTINCT FROM OLD.cancelled_at THEN
      RAISE EXCEPTION 'Cancellation fields may only be set when cancelling a ride request.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.guard_ride_requests_update() FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. Recreate public.get_rider_incoming_requests() safely
--    - Drops existing function first because the OUT return table adds
--      dropoff_latitude, dropoff_longitude, and dropoff_label (PostgreSQL
--      forbids altering a function's OUT row type via CREATE OR REPLACE alone).
--    - Preserves `distance_km DOUBLE PRECISION` matching Migration 0013/0015.
--    - Returns actual destination coordinates and actual destination label
--      (never replacing actual coordinates or custom labels with landmark data).
--    - Strictly preserves pre-agreement pickup privacy (omits pickup_latitude,
--      pickup_longitude, pickup_accuracy_m, pickup_note, pickup_landmark_id,
--      and customer identity/contact) and approved-rider verification guard.
-- -----------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.get_rider_incoming_requests();

CREATE OR REPLACE FUNCTION public.get_rider_incoming_requests()
RETURNS TABLE (
  notification_id UUID,
  ride_request_id UUID,
  notification_status public.notification_status,
  distance_km DOUBLE PRECISION,
  matching_stage SMALLINT,
  search_radius_m INTEGER,
  notification_expires_at TIMESTAMPTZ,
  request_status public.ride_request_status,
  pickup_zone_id UUID,
  pickup_zone_name TEXT,
  pickup_area_label TEXT,
  dropoff_landmark_id UUID,
  dropoff_landmark_name TEXT,
  dropoff_zone_id UUID,
  dropoff_zone_name TEXT,
  dropoff_latitude DOUBLE PRECISION,
  dropoff_longitude DOUBLE PRECISION,
  dropoff_label TEXT,
  dropoff_note TEXT,
  proposed_fare_ngn INTEGER,
  guidance_min_fare_ngn INTEGER,
  guidance_recommended_fare_ngn INTEGER,
  guidance_max_fare_ngn INTEGER,
  request_expires_at TIMESTAMPTZ,
  request_created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_now TIMESTAMPTZ := pg_catalog.now();
BEGIN
  IF v_uid IS NULL OR NOT app_private.is_approved_rider() THEN
    RAISE EXCEPTION 'Only active, approved, and fully verified riders may view incoming ride requests.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    rn.id AS notification_id,
    rr.id AS ride_request_id,
    rn.status AS notification_status,
    rn.distance_km,
    rn.matching_stage,
    rn.search_radius_m,
    rn.expires_at AS notification_expires_at,
    rr.status AS request_status,
    rr.pickup_zone_id,
    pz.name AS pickup_zone_name,
    COALESCE(NULLIF(pg_catalog.btrim(pz.name), '') || ' area', 'Pickup area') AS pickup_area_label,
    rr.dropoff_landmark_id,
    COALESCE(
      NULLIF(pg_catalog.btrim(rr.dropoff_label), ''),
      dl.name,
      NULLIF(pg_catalog.btrim(rr.dropoff_note), ''),
      dz.name,
      'Pinned destination'
    ) AS dropoff_landmark_name,
    rr.dropoff_zone_id,
    COALESCE(dz.name, 'Outside active zone') AS dropoff_zone_name,
    COALESCE(rr.dropoff_latitude, dl.latitude) AS dropoff_latitude,
    COALESCE(rr.dropoff_longitude, dl.longitude) AS dropoff_longitude,
    NULLIF(pg_catalog.btrim(rr.dropoff_label), '') AS dropoff_label,
    rr.dropoff_note,
    rr.proposed_fare_ngn,
    rr.guidance_min_fare_ngn,
    rr.guidance_recommended_fare_ngn,
    rr.guidance_max_fare_ngn,
    rr.expires_at AS request_expires_at,
    rr.created_at AS request_created_at
  FROM public.request_notifications rn
  INNER JOIN public.ride_requests rr ON rr.id = rn.ride_request_id
  INNER JOIN public.zones pz ON pz.id = rr.pickup_zone_id
  LEFT JOIN public.zones dz ON dz.id = rr.dropoff_zone_id
  LEFT JOIN public.landmarks dl ON dl.id = rr.dropoff_landmark_id
  WHERE rn.rider_id = v_uid
    AND rn.status IN (
      'sent'::public.notification_status,
      'viewed'::public.notification_status,
      'responded'::public.notification_status
    )
    AND rn.expires_at > v_now
    AND rr.status IN (
      'open'::public.ride_request_status,
      'negotiating'::public.ride_request_status
    )
    AND rr.matched_rider_id IS NULL
    AND rr.expires_at > v_now
  ORDER BY rn.created_at DESC
  LIMIT 25;
END;
$$;

REVOKE ALL ON FUNCTION public.get_rider_incoming_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_rider_incoming_requests() TO authenticated, service_role;
