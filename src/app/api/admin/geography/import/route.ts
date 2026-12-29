import { NextResponse, type NextRequest } from 'next/server';
import { requireAdminSession } from '@/lib/auth/server-auth';
import { verifyMutationOrigin } from '@/lib/auth/csrf';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import {
  MAX_GEO_IMPORT_BYTES,
  createAdminGeographyStore,
  importGeographyCatalogueWithStore,
  sanitizeGeoImportPreviewForClient,
} from '@/lib/admin/geography';
import {
  Grid3ProviderError,
  fetchGrid3ProviderCatalog,
  importGrid3StateWithStore,
} from '@/lib/admin/grid3-source';

/**
 * GET /api/admin/geography/import
 * Returns verified live metadata and available Nigerian states from the fixed
 * GRID3 NGA Operational Wards v4.0 ArcGIS Feature Service for authenticated admins.
 */
export async function GET() {
  const authResult = await requireAdminSession();
  if (!authResult.ok) {
    return NextResponse.json(
      { error: authResult.message },
      { status: authResult.status }
    );
  }

  try {
    const catalog = await fetchGrid3ProviderCatalog();
    return NextResponse.json(catalog, { status: 200 });
  } catch (err) {
    if (err instanceof Grid3ProviderError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }
    return NextResponse.json(
      {
        error: 'Unable to reach the official GRID3 ArcGIS Feature Service right now.',
        code: 'grid3_unavailable',
      },
      { status: 502 }
    );
  }
}

/**
 * POST /api/admin/geography/import
 * Supports two verified import paths (both authenticated admin + CSRF + ordinary session-bound Supabase client):
 *  1. Direct GRID3 v4.0 state import (`source: "grid3_arcgis_v4"`):
 *     - `mode: "preview"` -> queries fixed GRID3 v4.0 ArcGIS service for the selected state,
 *       paginates deterministically, validates every feature, performs ZERO DB writes.
 *     - `mode: "commit"`  -> requires `confirmImport: true`, idempotently upserts
 *       `geo_datasets` -> `geo_states` -> `geo_lgas` -> `geo_wards`, logs audit entry,
 *       and NEVER modifies `public.zones` or auto-activates any service zone.
 *  2. Manual GeoJSON upload (existing fallback, `source: "manual_geojson"` or omitted):
 *     - Preserves the 10 MB / 2,000-feature manual upload preview and commit workflow.
 */
export async function POST(request: NextRequest) {
  if (!verifyMutationOrigin(request)) {
    return NextResponse.json(
      { error: 'Invalid request origin.' },
      { status: 403 }
    );
  }

  const authResult = await requireAdminSession();
  if (!authResult.ok) {
    return NextResponse.json(
      { error: authResult.message },
      { status: authResult.status }
    );
  }

  const adminProfileId = authResult.context.profile?.id;
  if (!adminProfileId) {
    return NextResponse.json(
      { error: 'Verified administrator profile is required.' },
      { status: 403 }
    );
  }

  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredBytes = Number(contentLengthHeader);
    if (Number.isFinite(declaredBytes) && declaredBytes > MAX_GEO_IMPORT_BYTES) {
      return NextResponse.json(
        {
          error: `GeoJSON import payload exceeds the ${Math.round(MAX_GEO_IMPORT_BYTES / (1024 * 1024))} MB limit. Filter by state before uploading.`,
          code: 'payload_too_large',
        },
        { status: 413 }
      );
    }
  }

  let body: unknown;
  try {
    const rawText = await request.text();
    if (Buffer.byteLength(rawText, 'utf8') > MAX_GEO_IMPORT_BYTES) {
      return NextResponse.json(
        {
          error: `GeoJSON import payload exceeds the ${Math.round(MAX_GEO_IMPORT_BYTES / (1024 * 1024))} MB limit. Filter by state before uploading.`,
          code: 'payload_too_large',
        },
        { status: 413 }
      );
    }
    body = JSON.parse(rawText);
  } catch {
    return NextResponse.json(
      { error: 'Malformed JSON request body.', code: 'invalid_json' },
      { status: 400 }
    );
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: 'Supabase client is unavailable.' },
      { status: 503 }
    );
  }

  const store = createAdminGeographyStore(supabase);
  const isDirectGrid3Import =
    Boolean(body) &&
    typeof body === 'object' &&
    !Array.isArray(body) &&
    (body as Record<string, unknown>).source === 'grid3_arcgis_v4';

  const result = isDirectGrid3Import
    ? await importGrid3StateWithStore(store, adminProfileId, body)
    : await importGeographyCatalogueWithStore(store, adminProfileId, body);

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.error,
        code: result.code,
        ...(result.preview
          ? { preview: sanitizeGeoImportPreviewForClient(result.preview) }
          : {}),
      },
      { status: result.status }
    );
  }

  return NextResponse.json(
    {
      mode: result.mode,
      preview: sanitizeGeoImportPreviewForClient(result.preview),
      ...(result.commitResult ? { commitResult: result.commitResult } : {}),
    },
    { status: 200 }
  );
}

