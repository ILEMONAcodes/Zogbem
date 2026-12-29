import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requireAdminSession } from '@/lib/auth/server-auth';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import {
  DEFAULT_GEO_WARDS_PAGE_LIMIT,
  MAX_GEO_WARDS_PAGE_LIMIT,
  createAdminGeographyStore,
  listGeographyCatalogueWithStore,
} from '@/lib/admin/geography';

const uuidParamSchema = z.string().uuid();

/**
 * GET /api/admin/geography
 * Returns the hierarchical reference geography catalogue
 * (Nigeria -> State -> LGA -> Operational/Electoral Wards)
 * using the authenticated administrator's ordinary session-bound Supabase client,
 * with bounded state/LGA-scoped ward retrieval for multi-state scalability.
 */
export async function GET(request: NextRequest) {
  const authResult = await requireAdminSession();
  if (!authResult.ok) {
    return NextResponse.json(
      { error: authResult.message },
      { status: authResult.status }
    );
  }

  const searchParams = request.nextUrl.searchParams;
  const rawStateId = searchParams.get('stateId');
  const rawLgaId = searchParams.get('lgaId');
  const rawSearch = searchParams.get('search');
  const rawLimit = searchParams.get('limit');
  const rawOffset = searchParams.get('offset');

  let stateId: string | undefined;
  if (rawStateId) {
    const parsed = uuidParamSchema.safeParse(rawStateId);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid stateId filter.', code: 'invalid_state_id' },
        { status: 400 }
      );
    }
    stateId = parsed.data;
  }

  let lgaId: string | undefined;
  if (rawLgaId) {
    const parsed = uuidParamSchema.safeParse(rawLgaId);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid lgaId filter.', code: 'invalid_lga_id' },
        { status: 400 }
      );
    }
    lgaId = parsed.data;
  }

  let limit = DEFAULT_GEO_WARDS_PAGE_LIMIT;
  if (rawLimit !== null && rawLimit.trim() !== '') {
    const parsedLimit = Number(rawLimit);
    if (
      !Number.isInteger(parsedLimit) ||
      parsedLimit < 1 ||
      parsedLimit > MAX_GEO_WARDS_PAGE_LIMIT
    ) {
      return NextResponse.json(
        {
          error: `limit must be an integer between 1 and ${MAX_GEO_WARDS_PAGE_LIMIT}.`,
          code: 'invalid_limit',
        },
        { status: 400 }
      );
    }
    limit = parsedLimit;
  }

  let offset = 0;
  if (rawOffset !== null && rawOffset.trim() !== '') {
    const parsedOffset = Number(rawOffset);
    if (!Number.isInteger(parsedOffset) || parsedOffset < 0 || parsedOffset > 50_000) {
      return NextResponse.json(
        {
          error: 'offset must be a non-negative integer.',
          code: 'invalid_offset',
        },
        { status: 400 }
      );
    }
    offset = parsedOffset;
  }

  const search =
    rawSearch && rawSearch.trim().length > 0
      ? rawSearch.trim().slice(0, 100)
      : undefined;

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: 'Supabase client is unavailable.' },
      { status: 503 }
    );
  }

  const store = createAdminGeographyStore(supabase);
  const result = await listGeographyCatalogueWithStore(store, {
    stateId,
    lgaId,
    search,
    limit,
    offset,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, code: result.code },
      { status: result.status }
    );
  }

  return NextResponse.json(
    {
      migrationReady: result.migrationReady,
      datasets: result.datasets,
      states: result.states,
      lgas: result.lgas,
      wards: result.wards,
      ...(result.wardPagination ? { wardPagination: result.wardPagination } : {}),
    },
    { status: 200 }
  );
}

