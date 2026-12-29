/**
 * PHASE 1 — DIRECT GRID3 NGA OPERATIONAL WARDS v4.0 IMPORTER REGRESSION TESTS
 *
 * Verifies:
 *  - GRID3 v4.0 ArcGIS metadata parsing & live state discovery (including carried-over states)
 *  - Kwara state filtering & rejection of invalid/unsupported state codes or extra fields (URL/SQL injection)
 *  - v4.0 field normalization (OBJECTID, state, statecode, lga, ward, alt names, metadata)
 *  - Deterministic internal lga_code & version-specific ward_code, null inec_ward_code, OBJECTID source_identifier
 *  - Deterministic OBJECTID ASC pagination honoring maxRecordCount & exceededTransferLimit (top-level & properties)
 *  - Safe failure on network failures, ArcGIS error envelopes, incomplete pages, malformed features,
 *    duplicate OBJECTIDs, missing/ambiguous administrative names, and invalid geometries
 *  - Preview performs zero DB writes; commit requires confirmImport: true; repeated commits are idempotent
 *  - Audit logging recorded; zero touches to zones, zone_wards, landmarks, or fare tables
 *  - Manual GeoJSON upload fallback and 10 MiB limit preserved intact
 *  - Bounded ward pagination in listGeographyCatalogueWithStore and compact client preview sanitization
 *  - Admin auth, CSRF, and zero service_role invariants across all geography modules and routes
 *
 * Uses strictly synthetic in-memory fixtures and mocked fetchFn — never writes to live Supabase.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type {
  GeoDatasetRecord,
  GeoLgaRecord,
  GeoStateRecord,
  GeoWardRecord,
} from '../src/types/database';
import {
  MAX_GEO_IMPORT_BYTES,
  importGeographyCatalogueWithStore,
  listGeographyCatalogueWithStore,
  sanitizeGeoImportPreviewForClient,
  validateReferenceWardGeometry,
  type AdminGeographyStoreLike,
} from '../src/lib/admin/geography';
import {
  GRID3_V4_ARCGIS_LAYER_URL,
  GRID3_V4_CARRIED_OVER_STATE_CODES,
  GRID3_V4_OUT_FIELDS,
  Grid3ProviderError,
  buildInternalGrid3LgaCode,
  buildInternalGrid3V4WardCode,
  buildVerifiedStateWhereClause,
  clearGrid3CatalogCache,
  fetchGrid3ProviderCatalog,
  fetchGrid3StateWards,
  grid3DirectImportRequestSchema,
  importGrid3StateWithStore,
  normalizeAndValidateGrid3V4Features,
  parseGrid3AvailableStates,
  parseGrid3LayerMetadata,
} from '../src/lib/admin/grid3-source';

const ROOT = process.cwd();
const ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function readProjectFile(relativePath: string): string {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

const NOOP_SLEEP = async () => {};

function makeSquarePolygon(minLng: number, minLat: number, size = 0.02) {
  return {
    type: 'Polygon' as const,
    coordinates: [
      [
        [minLng, minLat],
        [minLng + size, minLat],
        [minLng + size, minLat + size],
        [minLng, minLat + size],
        [minLng, minLat],
      ],
    ],
  };
}

function makeGrid3LayerMetadataPayload(overrides: Record<string, unknown> = {}) {
  return {
    name: 'GRID3_NGA_operational_wards_v4_0',
    geometryType: 'esriGeometryPolygon',
    objectIdField: 'OBJECTID',
    maxRecordCount: 2000,
    supportedQueryFormats: 'JSON, geoJSON, PBF',
    advancedQueryCapabilities: {
      supportsPagination: true,
      supportsOrderBy: true,
      supportsDistinct: true,
    },
    extent: {
      spatialReference: { wkid: 4326, latestWkid: 4326 },
    },
    description:
      '<p>This release updates the boundaries for 31 states and the FCT. Benue, Cross River, Ebonyi, Plateau and Taraba are included but have not been updated, and will be updated in the December release.</p><p>Dataset citation: Center for Integrated Earth System Information (CIESIN), Columbia University 2026. GRID3 NGA - Operational Wards v4.0. New York: Columbia University. https://doi.org/10.7916/3v3g-f998. Contacts and data queries: info@grid3.org</p>',
    fields: GRID3_V4_OUT_FIELDS.map((name) => ({
      name,
      type: name === 'OBJECTID' ? 'esriFieldTypeOID' : 'esriFieldTypeString',
    })),
    ...overrides,
  };
}

function makeStatesQueryPayload() {
  return {
    features: [
      { attributes: { state: 'Benue', statecode: 'BE' } },
      { attributes: { state: 'Cross River', statecode: 'CR' } },
      { attributes: { state: 'Ebonyi', statecode: 'EB' } },
      { attributes: { state: 'Kwara', statecode: 'KW' } },
      { attributes: { state: 'Lagos', statecode: 'LA' } },
      { attributes: { state: 'Plateau', statecode: 'PL' } },
      { attributes: { state: 'Taraba', statecode: 'TA' } },
    ],
  };
}

function makeGrid3Feature(params: {
  objectId: number;
  state?: string;
  statecode?: string;
  lga?: string;
  lga_alt_names?: string | null;
  ward?: string;
  ward_alt_names?: string | null;
  ward_v1_grid3?: string | null;
  ward_in_grid3_ward_list?: number | null;
  multipart_count?: number;
  source?: string;
  date?: string;
  area_sqkm?: number;
  geometry?: unknown;
}) {
  return {
    type: 'Feature',
    id: params.objectId,
    properties: {
      OBJECTID: params.objectId,
      country: 'Nigeria',
      iso3: 'NGA',
      state: params.state ?? 'Kwara',
      statecode: params.statecode ?? 'KW',
      lga: params.lga ?? 'Ilorin South',
      lga_alt_names: params.lga_alt_names ?? 'Ilorin-South',
      ward: params.ward ?? `Synthetic Ward ${params.objectId}`,
      ward_alt_names: params.ward_alt_names ?? null,
      ward_v1_grid3: params.ward_v1_grid3 ?? 'Legacy Ward Name',
      ward_in_grid3_ward_list: params.ward_in_grid3_ward_list ?? 1,
      multipart_count: params.multipart_count ?? 1,
      source: params.source ?? 'GRID3/INEC',
      date: params.date ?? '2026-10-01',
      area_sqkm: params.area_sqkm ?? 14.25,
    },
    geometry: params.geometry ?? makeSquarePolygon(4.5 + params.objectId * 0.001, 8.45),
  };
}

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createMockGrid3Fetch(params: {
  metadata?: unknown;
  states?: unknown;
  featuresByStateCode?: Record<string, unknown[]>;
  maxRecordCount?: number;
  exceededFlagPlacement?: 'properties' | 'topLevel';
  onRequest?: (url: URL, callIndex: number) => Response | null | void;
}): { fetchFn: typeof fetch; requestedUrls: URL[] } {
  const requestedUrls: URL[] = [];
  const metadata =
    params.metadata ??
    makeGrid3LayerMetadataPayload(
      params.maxRecordCount ? { maxRecordCount: params.maxRecordCount } : {}
    );
  const states = params.states ?? makeStatesQueryPayload();
  const featuresByStateCode = params.featuresByStateCode ?? {};

  const fetchFn: typeof fetch = async (input) => {
    const urlStr = typeof input === 'string' ? input : input.toString();
    const url = new URL(urlStr);
    const callIdx = requestedUrls.length;
    requestedUrls.push(url);

    if (params.onRequest) {
      const override = params.onRequest(url, callIdx);
      if (override instanceof Response) {
        return override;
      }
    }

    if (url.pathname.endsWith('/FeatureServer/0')) {
      return makeJsonResponse(metadata);
    }

    if (url.pathname.endsWith('/FeatureServer/0/query')) {
      if (url.searchParams.get('returnDistinctValues') === 'true') {
        return makeJsonResponse(states);
      }
      const where = url.searchParams.get('where') ?? '';
      const match = where.match(/^statecode='([A-Z]{2,6})'$/);
      const stateCode = match?.[1] ?? '';
      const allFeatures = featuresByStateCode[stateCode] ?? [];

      if (url.searchParams.get('returnCountOnly') === 'true') {
        return makeJsonResponse({ count: allFeatures.length });
      }

      const offset = Number(url.searchParams.get('resultOffset') ?? '0');
      const pageSize = Number(url.searchParams.get('resultRecordCount') ?? '100');
      const slice = allFeatures.slice(offset, offset + pageSize);
      const hasMore = offset + slice.length < allFeatures.length;

      if (params.exceededFlagPlacement === 'topLevel') {
        return makeJsonResponse({
          type: 'FeatureCollection',
          exceededTransferLimit: hasMore,
          features: slice,
        });
      }

      return makeJsonResponse({
        type: 'FeatureCollection',
        properties: hasMore ? { exceededTransferLimit: true } : {},
        features: slice,
      });
    }

    return makeJsonResponse({ error: { code: 404, message: 'Not found' } }, 404);
  };

  return { fetchFn, requestedUrls };
}

function createInMemoryGeographyStore() {
  const datasets: GeoDatasetRecord[] = [];
  const states: GeoStateRecord[] = [];
  const lgas: GeoLgaRecord[] = [];
  const wards: GeoWardRecord[] = [];
  const auditLogs: Array<Record<string, unknown>> = [];
  let writeCount = 0;
  let seq = 1;
  const nextUuid = () =>
    `10000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`;

  const store: AdminGeographyStoreLike = {
    async listDatasets() {
      return { data: datasets.map((d) => ({ ...d })), error: null };
    },
    async listStates() {
      return { data: states.map((s) => ({ ...s })), error: null };
    },
    async listLgas(stateId?: string) {
      return {
        data: lgas
          .filter((l) => !stateId || l.state_id === stateId)
          .map((l) => ({ ...l })),
        error: null,
      };
    },
    async listWards(filters) {
      let rows = wards.map((w) => ({ ...w }));
      if (filters?.lgaId) {
        rows = rows.filter((w) => w.lga_id === filters.lgaId);
      } else if (filters?.lgaIds) {
        const set = new Set(filters.lgaIds);
        rows = rows.filter((w) => set.has(w.lga_id));
      }
      if (filters?.search) {
        const q = filters.search.trim().toLowerCase();
        rows = rows.filter(
          (w) =>
            w.name.toLowerCase().includes(q) ||
            w.ward_code.toLowerCase().includes(q)
        );
      }
      const total = rows.length;
      const offset = Math.max(0, filters?.offset ?? 0);
      const limit = Math.max(1, filters?.limit ?? 250);
      return {
        data: rows.slice(offset, offset + limit),
        count: total,
        error: null,
      };
    },
    async upsertDataset(payload) {
      writeCount += 1;
      const now = '2026-10-15T10:00:00Z';
      const idx = datasets.findIndex((d) => d.dataset_key === payload.dataset_key);
      if (idx >= 0) {
        datasets[idx] = { ...datasets[idx], ...payload, updated_at: now };
        return { data: { ...datasets[idx] }, error: null };
      }
      const created: GeoDatasetRecord = {
        id: nextUuid(),
        ...payload,
        created_at: now,
        updated_at: now,
      };
      datasets.push(created);
      return { data: { ...created }, error: null };
    },
    async listStateCodes() {
      return {
        data: states.map((s) => ({ id: s.id, state_code: s.state_code })),
        error: null,
      };
    },
    async upsertStates(rows) {
      writeCount += 1;
      const now = '2026-10-15T10:00:00Z';
      const out: GeoStateRecord[] = [];
      for (const row of rows) {
        const idx = states.findIndex((s) => s.state_code === row.state_code);
        if (idx >= 0) {
          states[idx] = { ...states[idx], ...row, updated_at: now };
          out.push({ ...states[idx] });
        } else {
          const created: GeoStateRecord = {
            id: nextUuid(),
            ...row,
            created_at: now,
            updated_at: now,
          };
          states.push(created);
          out.push({ ...created });
        }
      }
      return { data: out, error: null };
    },
    async listLgaCodes() {
      return {
        data: lgas.map((l) => ({ id: l.id, lga_code: l.lga_code })),
        error: null,
      };
    },
    async upsertLgas(rows) {
      writeCount += 1;
      const now = '2026-10-15T10:00:00Z';
      const out: GeoLgaRecord[] = [];
      for (const row of rows) {
        const idx = lgas.findIndex((l) => l.lga_code === row.lga_code);
        if (idx >= 0) {
          lgas[idx] = { ...lgas[idx], ...row, updated_at: now };
          out.push({ ...lgas[idx] });
        } else {
          const created: GeoLgaRecord = {
            id: nextUuid(),
            ...row,
            created_at: now,
            updated_at: now,
          };
          lgas.push(created);
          out.push({ ...created });
        }
      }
      return { data: out, error: null };
    },
    async listWardCodes(wardCodes?: string[]) {
      const filtered =
        Array.isArray(wardCodes) && wardCodes.length > 0
          ? wards.filter((w) => wardCodes.includes(w.ward_code))
          : wards;
      return {
        data: filtered.map((w) => ({ id: w.id, ward_code: w.ward_code })),
        error: null,
      };
    },
    async upsertWards(rows) {
      writeCount += 1;
      const now = '2026-10-15T10:00:00Z';
      const out: GeoWardRecord[] = [];
      for (const row of rows) {
        const idx = wards.findIndex((w) => w.ward_code === row.ward_code);
        if (idx >= 0) {
          wards[idx] = { ...wards[idx], ...row, updated_at: now };
          out.push({ ...wards[idx] });
        } else {
          const created: GeoWardRecord = {
            id: nextUuid(),
            ...row,
            created_at: now,
            updated_at: now,
          };
          wards.push(created);
          out.push({ ...created });
        }
      }
      return { data: out, error: null };
    },
    async insertAuditLog(entry) {
      writeCount += 1;
      auditLogs.push(entry);
      return { error: null };
    },
  };

  return {
    store,
    datasets,
    states,
    lgas,
    wards,
    auditLogs,
    getWriteCount: () => writeCount,
  };
}

test('1. GRID3 v4.0 metadata parsing and state discovery flag carried-over states and preselect Kwara', async () => {
  clearGrid3CatalogCache();
  const meta = parseGrid3LayerMetadata(makeGrid3LayerMetadataPayload());
  assert.equal(meta.geometryType, 'esriGeometryPolygon');
  assert.equal(meta.objectIdField, 'OBJECTID');
  assert.equal(meta.maxRecordCount, 2000);
  assert.equal(meta.supportsPagination, true);
  assert.equal(meta.supportsGeoJson, true);
  assert.equal(meta.spatialReferenceWkid, 4326);
  assert.deepEqual(meta.carriedOverStateNames, [
    'Benue',
    'Cross River',
    'Ebonyi',
    'Plateau',
    'Taraba',
  ]);
  assert.ok(meta.citation.includes('10.7916/3v3g-f998'));

  const { fetchFn } = createMockGrid3Fetch({});
  const catalog = await fetchGrid3ProviderCatalog({
    fetchFn,
    sleepFn: NOOP_SLEEP,
    bypassCache: true,
  });

  assert.equal(catalog.provider, 'grid3_arcgis_v4');
  assert.equal(catalog.sourceUrl, GRID3_V4_ARCGIS_LAYER_URL);
  assert.equal(catalog.defaultStateCode, 'KW');
  assert.equal(catalog.carriedOverStates.length, 5);
  for (const code of GRID3_V4_CARRIED_OVER_STATE_CODES) {
    const found = catalog.states.find((s) => s.stateCode === code);
    assert.ok(found, `Expected carried-over state ${code}`);
    assert.equal(found.updatedInV4, false);
  }
  const kwara = catalog.states.find((s) => s.stateCode === 'KW');
  assert.ok(kwara);
  assert.equal(kwara.updatedInV4, true);

  // Reject invalid geometryType or missing required fields
  assert.throws(
    () =>
      parseGrid3LayerMetadata(
        makeGrid3LayerMetadataPayload({ geometryType: 'esriGeometryPoint' })
      ),
    (err: unknown) =>
      err instanceof Grid3ProviderError && err.code === 'grid3_invalid_geometry_type'
  );
  assert.throws(
    () =>
      parseGrid3LayerMetadata(
        makeGrid3LayerMetadataPayload({
          fields: [{ name: 'OBJECTID' }, { name: 'state' }],
        })
      ),
    (err: unknown) =>
      err instanceof Grid3ProviderError && err.code === 'grid3_schema_mismatch'
  );
  assert.throws(
    () => parseGrid3AvailableStates({ features: [] }),
    (err: unknown) =>
      err instanceof Grid3ProviderError && err.code === 'grid3_empty_states_response'
  );
});

test('2. Strict request validation rejects unsupported state codes, SQL injection, and caller-supplied URLs', async () => {
  // Valid payload
  const good = grid3DirectImportRequestSchema.safeParse({
    source: 'grid3_arcgis_v4',
    mode: 'preview',
    stateCode: 'kw',
  });
  assert.equal(good.success, true);
  if (good.success) {
    assert.equal(good.data.stateCode, 'KW');
  }

  // Reject SQL injection in stateCode
  const sqlAttempt = grid3DirectImportRequestSchema.safeParse({
    source: 'grid3_arcgis_v4',
    mode: 'preview',
    stateCode: "KW' OR '1'='1",
  });
  assert.equal(sqlAttempt.success, false);

  // Reject arbitrary URL or SQL where override via .strict()
  const urlOverride = grid3DirectImportRequestSchema.safeParse({
    source: 'grid3_arcgis_v4',
    mode: 'preview',
    stateCode: 'KW',
    sourceUrl: 'https://evil.example.com/FeatureServer/0',
  });
  assert.equal(urlOverride.success, false);

  const whereOverride = grid3DirectImportRequestSchema.safeParse({
    source: 'grid3_arcgis_v4',
    mode: 'preview',
    stateCode: 'KW',
    where: '1=1',
  });
  assert.equal(whereOverride.success, false);

  // Safe where clause builder
  assert.equal(buildVerifiedStateWhereClause('kw'), "statecode='KW'");
  assert.throws(
    () => buildVerifiedStateWhereClause("KW' OR 1=1--"),
    (err: unknown) =>
      err instanceof Grid3ProviderError && err.code === 'invalid_state_code'
  );

  // Unsupported state code not present in live GRID3 catalog
  const { fetchFn } = createMockGrid3Fetch({});
  await assert.rejects(
    () =>
      fetchGrid3StateWards('ZZ', {
        fetchFn,
        sleepFn: NOOP_SLEEP,
        bypassCache: true,
      }),
    (err: unknown) =>
      err instanceof Grid3ProviderError &&
      err.code === 'unsupported_state_code' &&
      err.status === 400
  );
});

test('3. v4.0 field normalization maps actual v4.0 fields, leaves inecWardCode null, and generates deterministic internal codes within Migration 0012 limits', () => {
  const lgaCode1 = buildInternalGrid3LgaCode('KW', 'Ilorin South');
  const lgaCode2 = buildInternalGrid3LgaCode('kw', '  ilorin   south ');
  assert.equal(lgaCode1, lgaCode2);
  assert.ok(lgaCode1.startsWith('INT-LGA-KW-'));
  assert.ok(lgaCode1.length <= 48, 'lga_code must fit Migration 0012 <= 48 char check');

  const longLgaCode = buildInternalGrid3LgaCode(
    'KW',
    'Extremely Long Synthetic Local Government Area Name Exceeding Forty Eight Characters'
  );
  assert.ok(longLgaCode.length <= 48);

  const wardCode1 = buildInternalGrid3V4WardCode('KW', 5812);
  assert.equal(wardCode1, 'INT-G3V4-KW-OID-5812');
  assert.ok(wardCode1.length <= 64, 'ward_code must fit Migration 0012 <= 64 char check');

  const features = [
    makeGrid3Feature({
      objectId: 5812,
      lga: 'Ilorin South',
      lga_alt_names: 'Ilorin-South',
      ward: 'Balogun Fulani I',
      ward_alt_names: 'Balogun Fulani 1',
      ward_v1_grid3: 'Balogun Fulani',
      ward_in_grid3_ward_list: 1,
      multipart_count: 1,
      source: 'GRID3/INEC',
      date: '2026-10-01',
      area_sqkm: 6.42,
    }),
    makeGrid3Feature({
      objectId: 5813,
      lga: 'Offa',
      lga_alt_names: null,
      ward: 'Shawo Central',
      ward_alt_names: null,
      multipart_count: 2,
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          makeSquarePolygon(4.71, 8.14, 0.015).coordinates,
          makeSquarePolygon(4.73, 8.14, 0.01).coordinates,
        ],
      },
    }),
  ];

  const preview = normalizeAndValidateGrid3V4Features({
    features,
    expectedState: {
      stateCode: 'KW',
      stateName: 'Kwara',
      updatedInV4: true,
      majorUpdateInV4: false,
      releaseNote: 'Updated in GRID3 v4.0 (October 2026).',
    },
    pagesFetched: 1,
    expectedFeatureCount: 2,
  });

  assert.equal(preview.valid, true);
  assert.equal(preview.totalFeatures, 2);
  assert.equal(preview.validFeatureCount, 2);
  assert.equal(preview.invalidFeatureCount, 0);
  assert.equal(preview.validGeometryCount, 2);
  assert.equal(preview.invalidGeometryCount, 0);
  assert.equal(preview.states.length, 1);
  assert.equal(preview.states[0].stateCode, 'KW');
  assert.equal(preview.states[0].name, 'Kwara');
  assert.equal(preview.lgas.length, 2);
  assert.ok(preview.lgas.every((l) => l.lgaCode.startsWith('INT-LGA-KW-')));
  assert.ok(preview.lgas.every((l) => l.sourceIdentifier === null));

  const w1 = preview.wards.find((w) => w.sourceIdentifier === '5812');
  assert.ok(w1);
  assert.equal(w1.wardCode, 'INT-G3V4-KW-OID-5812');
  assert.equal(w1.inecWardCode, null);
  assert.equal(w1.sourceProperties.OBJECTID, 5812);
  assert.equal(w1.sourceProperties.lga_alt_names, 'Ilorin-South');
  assert.equal(w1.sourceProperties.ward_alt_names, 'Balogun Fulani 1');
  assert.equal(w1.sourceProperties.ward_v1_grid3, 'Balogun Fulani');
  assert.equal(w1.sourceProperties.ward_in_grid3_ward_list, 1);
  assert.equal(w1.sourceProperties.multipart_count, 1);
  assert.equal(w1.sourceProperties.source, 'GRID3/INEC');
  assert.equal(w1.sourceProperties.date, '2026-10-01');
  assert.equal(w1.sourceProperties.area_sqkm, 6.42);
  assert.equal(w1.sourceProperties.has_official_ward_code, false);
  assert.equal(w1.sourceProperties.has_official_lga_code, false);
});

test('4. Multi-page pagination uses OBJECTID ASC, respects maxRecordCount, and handles exceededTransferLimit in both locations', async () => {
  const kwFeatures = Array.from({ length: 7 }, (_, i) =>
    makeGrid3Feature({
      objectId: 100 + i,
      lga: i < 4 ? 'Ilorin South' : 'Ilorin West',
      ward: `Ward ${i + 1}`,
    })
  );

  // Case A: exceededTransferLimit inside GeoJSON `properties` and clamped by maxRecordCount=3
  const mockA = createMockGrid3Fetch({
    featuresByStateCode: { KW: kwFeatures },
    maxRecordCount: 3,
    exceededFlagPlacement: 'properties',
  });

  const resA = await fetchGrid3StateWards('KW', {
    fetchFn: mockA.fetchFn,
    sleepFn: NOOP_SLEEP,
    pageSize: 50, // must be clamped down to maxRecordCount (3)
    bypassCache: true,
  });

  assert.equal(resA.expectedFeatureCount, 7);
  assert.equal(resA.retrievedFeatureCount, 7);
  assert.equal(resA.pagesFetched, 3);
  assert.equal(resA.pageSizeUsed, 3);
  assert.equal(resA.exceededTransferLimitSeen, true);

  const pageQueriesA = mockA.requestedUrls.filter(
    (u) => u.searchParams.get('f') === 'geojson'
  );
  assert.equal(pageQueriesA.length, 3);
  assert.deepEqual(
    pageQueriesA.map((u) => ({
      where: u.searchParams.get('where'),
      offset: u.searchParams.get('resultOffset'),
      count: u.searchParams.get('resultRecordCount'),
      orderBy: u.searchParams.get('orderByFields'),
      outSR: u.searchParams.get('outSR'),
    })),
    [
      { where: "statecode='KW'", offset: '0', count: '3', orderBy: 'OBJECTID ASC', outSR: '4326' },
      { where: "statecode='KW'", offset: '3', count: '3', orderBy: 'OBJECTID ASC', outSR: '4326' },
      { where: "statecode='KW'", offset: '6', count: '3', orderBy: 'OBJECTID ASC', outSR: '4326' },
    ]
  );

  // Case B: exceededTransferLimit at top level of GeoJSON page
  const mockB = createMockGrid3Fetch({
    featuresByStateCode: { KW: kwFeatures },
    maxRecordCount: 4,
    exceededFlagPlacement: 'topLevel',
  });
  const resB = await fetchGrid3StateWards('KW', {
    fetchFn: mockB.fetchFn,
    sleepFn: NOOP_SLEEP,
    pageSize: 4,
    bypassCache: true,
  });
  assert.equal(resB.pagesFetched, 2);
  assert.equal(resB.retrievedFeatureCount, 7);
  assert.equal(resB.exceededTransferLimitSeen, true);
});

test('5. Safe failure on retries/network outages, ArcGIS error envelopes, incomplete transfers, malformed features, duplicates, and invalid geometries', async () => {
  const kwFeatures = [
    makeGrid3Feature({ objectId: 1, ward: 'Ward Alpha' }),
    makeGrid3Feature({ objectId: 2, ward: 'Ward Beta' }),
    makeGrid3Feature({ objectId: 3, ward: 'Ward Gamma' }),
  ];

  // 5a. Transient HTTP 503 retries and succeeds
  let failOnce = true;
  const mockRetry = createMockGrid3Fetch({
    featuresByStateCode: { KW: kwFeatures },
    onRequest: (url) => {
      if (url.searchParams.get('f') === 'geojson' && failOnce) {
        failOnce = false;
        return new Response('Service temporarily unavailable', { status: 503 });
      }
      return null;
    },
  });
  const recovered = await fetchGrid3StateWards('KW', {
    fetchFn: mockRetry.fetchFn,
    sleepFn: NOOP_SLEEP,
    maxAttempts: 3,
    bypassCache: true,
  });
  assert.equal(recovered.retrievedFeatureCount, 3);

  // 5b. Persistent network error fails safely with Grid3ProviderError
  const failingFetch: typeof fetch = async () => {
    throw new TypeError('socket hang up');
  };
  await assert.rejects(
    () =>
      fetchGrid3ProviderCatalog({
        fetchFn: failingFetch,
        sleepFn: NOOP_SLEEP,
        maxAttempts: 2,
        bypassCache: true,
      }),
    (err: unknown) =>
      err instanceof Grid3ProviderError && err.code === 'grid3_network_error'
  );

  // 5c. ArcGIS JSON error envelope inside HTTP 200
  const mockArcGisError = createMockGrid3Fetch({
    onRequest: (url) => {
      if (url.searchParams.get('returnCountOnly') === 'true') {
        return makeJsonResponse({
          error: { code: 400, message: 'Unable to complete operation.' },
        });
      }
      return null;
    },
  });
  await assert.rejects(
    () =>
      fetchGrid3StateWards('KW', {
        fetchFn: mockArcGisError.fetchFn,
        sleepFn: NOOP_SLEEP,
        maxAttempts: 2,
        bypassCache: true,
      }),
    (err: unknown) =>
      err instanceof Grid3ProviderError && err.code === 'grid3_arcgis_error'
  );

  // 5d. Incomplete page (provider reports count=3, returns 2 without exceededTransferLimit)
  const mockIncomplete = createMockGrid3Fetch({
    featuresByStateCode: { KW: kwFeatures },
    onRequest: (url) => {
      if (url.searchParams.get('f') === 'geojson') {
        return makeJsonResponse({
          type: 'FeatureCollection',
          features: kwFeatures.slice(0, 2), // missing 3rd feature & no exceededTransferLimit
        });
      }
      return null;
    },
  });
  await assert.rejects(
    () =>
      fetchGrid3StateWards('KW', {
        fetchFn: mockIncomplete.fetchFn,
        sleepFn: NOOP_SLEEP,
        bypassCache: true,
      }),
    (err: unknown) =>
      err instanceof Grid3ProviderError && err.code === 'grid3_incomplete_transfer'
  );

  // 5e. Validation catches duplicate OBJECTID, missing fields, wrong statecode, ambiguous LGA, and self-intersecting bowtie geometry
  const bowtiePolygon = {
    type: 'Polygon',
    coordinates: [
      [
        [4.50, 8.40],
        [4.52, 8.42],
        [4.52, 8.40],
        [4.50, 8.42],
        [4.50, 8.40],
      ],
    ],
  };
  assert.equal(validateReferenceWardGeometry(bowtiePolygon).ok, false);

  // High-vertex valid polygon (> 4000 vertices, realistic for GRID3 coastlines/rivers) passes
  const highVertexRing: Array<[number, number]> = [];
  const totalPts = 5200;
  for (let i = 0; i < totalPts; i += 1) {
    const angle = (2 * Math.PI * i) / totalPts;
    highVertexRing.push([
      Number((4.55 + 0.05 * Math.cos(angle)).toFixed(6)),
      Number((8.48 + 0.05 * Math.sin(angle)).toFixed(6)),
    ]);
  }
  highVertexRing.push([highVertexRing[0][0], highVertexRing[0][1]]);
  assert.equal(
    validateReferenceWardGeometry({ type: 'Polygon', coordinates: [highVertexRing] }).ok,
    true
  );

  const problematicPreview = normalizeAndValidateGrid3V4Features({
    features: [
      makeGrid3Feature({ objectId: 10, lga: 'Ilorin South', ward: 'Valid Ward' }),
      makeGrid3Feature({ objectId: 10, lga: 'Ilorin South', ward: 'Duplicate OID Ward' }),
      makeGrid3Feature({ objectId: 11, lga: 'Ilorin-South', ward: 'Ambiguous LGA Spelling' }),
      makeGrid3Feature({ objectId: 12, statecode: 'LA', state: 'Lagos', ward: 'Wrong State' }),
      makeGrid3Feature({ objectId: 13, ward: '', lga: 'Offa' }),
      makeGrid3Feature({ objectId: 14, lga: 'Offa', ward: 'Bowtie Ward', geometry: bowtiePolygon }),
    ],
    expectedState: {
      stateCode: 'KW',
      stateName: 'Kwara',
      updatedInV4: true,
      majorUpdateInV4: false,
      releaseNote: 'Updated in v4.0',
    },
  });

  assert.equal(problematicPreview.valid, false);
  assert.equal(problematicPreview.validFeatureCount, 1);
  assert.equal(problematicPreview.invalidFeatureCount, 5);
  assert.equal(problematicPreview.invalidGeometryCount, 1);
  assert.deepEqual(problematicPreview.duplicateSourceIdentifiers, ['10']);
  assert.ok((problematicPreview.ambiguousRelationships ?? []).length >= 3);
  assert.equal(problematicPreview.errors.length, 5);
});

test('6. Preview executes zero DB writes; commit requires confirmImport: true; repeated commits are idempotent and audit-logged without touching zones', async () => {
  const kwFeatures = [
    makeGrid3Feature({ objectId: 501, lga: 'Ilorin South', ward: 'Ward A' }),
    makeGrid3Feature({ objectId: 502, lga: 'Ilorin South', ward: 'Ward B' }),
    makeGrid3Feature({ objectId: 503, lga: 'Offa', ward: 'Ward C' }),
  ];
  const { fetchFn } = createMockGrid3Fetch({
    featuresByStateCode: { KW: kwFeatures },
    maxRecordCount: 2,
  });
  const mem = createInMemoryGeographyStore();

  // Preview -> ZERO DB writes
  const previewRes = await importGrid3StateWithStore(
    mem.store,
    ADMIN_ID,
    { source: 'grid3_arcgis_v4', mode: 'preview', stateCode: 'KW' },
    { fetchFn, sleepFn: NOOP_SLEEP, pageSize: 2, bypassCache: true }
  );
  assert.equal(previewRes.ok, true);
  assert.equal(mem.getWriteCount(), 0);
  assert.equal(mem.states.length, 0);
  assert.equal(mem.lgas.length, 0);
  assert.equal(mem.wards.length, 0);
  assert.equal(mem.auditLogs.length, 0);

  if (previewRes.ok) {
    assert.equal(previewRes.preview.valid, true);
    assert.equal(previewRes.preview.pagesFetched, 2);
    // Client preview sanitizer strips heavy ward geometry arrays while preserving summary counts
    const clientPreview = sanitizeGeoImportPreviewForClient(previewRes.preview);
    assert.equal(clientPreview.wards.length, 0);
    assert.equal(clientPreview.validFeatureCount, 3);
    assert.equal(clientPreview.lgas.length, 2);
  }

  // Commit without confirmImport: true -> blocked with zero DB writes
  const unconfirmedRes = await importGrid3StateWithStore(
    mem.store,
    ADMIN_ID,
    { source: 'grid3_arcgis_v4', mode: 'commit', stateCode: 'KW' },
    { fetchFn, sleepFn: NOOP_SLEEP, pageSize: 2, bypassCache: true }
  );
  assert.equal(unconfirmedRes.ok, false);
  if (!unconfirmedRes.ok) {
    assert.equal(unconfirmedRes.code, 'import_confirmation_required');
  }
  assert.equal(mem.getWriteCount(), 0);

  // First confirmed commit -> creates 1 state, 2 LGAs, 3 wards + 1 audit log
  const commit1 = await importGrid3StateWithStore(
    mem.store,
    ADMIN_ID,
    {
      source: 'grid3_arcgis_v4',
      mode: 'commit',
      confirmImport: true,
      stateCode: 'KW',
    },
    { fetchFn, sleepFn: NOOP_SLEEP, pageSize: 2, bypassCache: true }
  );
  assert.equal(commit1.ok, true);
  if (commit1.ok && commit1.commitResult) {
    assert.equal(commit1.commitResult.importSource, 'grid3_arcgis_v4');
    assert.equal(commit1.commitResult.selectedStateCode, 'KW');
    assert.equal(commit1.commitResult.statesCreated, 1);
    assert.equal(commit1.commitResult.statesUpdated, 0);
    assert.equal(commit1.commitResult.lgasCreated, 2);
    assert.equal(commit1.commitResult.lgasUpdated, 0);
    assert.equal(commit1.commitResult.wardsCreated, 3);
    assert.equal(commit1.commitResult.wardsUpdated, 0);
    assert.equal(commit1.commitResult.failures, 0);
  }

  assert.equal(mem.datasets.length, 1);
  assert.equal(mem.datasets[0].source_url, GRID3_V4_ARCGIS_LAYER_URL);
  assert.equal(mem.states.length, 1);
  assert.equal(mem.lgas.length, 2);
  assert.equal(mem.wards.length, 3);
  assert.ok(mem.wards.every((w) => w.inec_ward_code === null));
  assert.ok(mem.wards.every((w) => w.ward_code.startsWith('INT-G3V4-KW-OID-')));
  assert.deepEqual(
    mem.wards.map((w) => w.source_identifier).sort(),
    ['501', '502', '503']
  );

  // Audit log entry verified
  assert.equal(mem.auditLogs.length, 1);
  assert.equal(mem.auditLogs[0].action, 'geography_reference_imported');
  assert.equal(mem.auditLogs[0].target_table, 'geo_datasets');
  const afterState = mem.auditLogs[0].after_state as Record<string, unknown>;
  assert.equal(afterState.import_source, 'grid3_arcgis_v4');
  assert.equal(afterState.selected_state_code, 'KW');
  assert.equal(afterState.pages_fetched, 2);

  // Second identical commit -> 100% idempotent (0 created, all updated, zero duplicate rows)
  const commit2 = await importGrid3StateWithStore(
    mem.store,
    ADMIN_ID,
    {
      source: 'grid3_arcgis_v4',
      mode: 'commit',
      confirmImport: true,
      stateCode: 'KW',
    },
    { fetchFn, sleepFn: NOOP_SLEEP, pageSize: 2, bypassCache: true }
  );
  assert.equal(commit2.ok, true);
  if (commit2.ok && commit2.commitResult) {
    assert.equal(commit2.commitResult.statesCreated, 0);
    assert.equal(commit2.commitResult.statesUpdated, 1);
    assert.equal(commit2.commitResult.lgasCreated, 0);
    assert.equal(commit2.commitResult.lgasUpdated, 2);
    assert.equal(commit2.commitResult.wardsCreated, 0);
    assert.equal(commit2.commitResult.wardsUpdated, 3);
  }
  assert.equal(mem.states.length, 1);
  assert.equal(mem.lgas.length, 2);
  assert.equal(mem.wards.length, 3);
  assert.equal(mem.auditLogs.length, 2);

  // Bounded ward pagination in listGeographyCatalogueWithStore
  const paged1 = await listGeographyCatalogueWithStore(mem.store, {
    stateId: mem.states[0].id,
    limit: 2,
    offset: 0,
  });
  assert.equal(paged1.ok, true);
  if (paged1.ok) {
    assert.equal(paged1.wards.length, 2);
    assert.equal(paged1.wardPagination?.totalMatching, 3);
    assert.equal(paged1.wardPagination?.hasMore, true);
  }
  const paged2 = await listGeographyCatalogueWithStore(mem.store, {
    stateId: mem.states[0].id,
    limit: 2,
    offset: 2,
  });
  assert.equal(paged2.ok, true);
  if (paged2.ok) {
    assert.equal(paged2.wards.length, 1);
    assert.equal(paged2.wardPagination?.hasMore, false);
  }
});

test('7. Existing manual GeoJSON upload fallback and 10 MiB limit remain intact', async () => {
  assert.equal(MAX_GEO_IMPORT_BYTES, 10 * 1024 * 1024);
  const mem = createInMemoryGeographyStore();

  const manualGeoJson = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {
          statecode: 'KW',
          statename: 'Kwara',
          lgacode: 'KW001',
          lganame: 'Ilorin South',
          wardcode: 'KW00101',
          wardname: 'Manual Ward One',
          inec_ward_code: 'INEC-KW-01',
        },
        geometry: makeSquarePolygon(4.6, 8.48),
      },
    ],
  };

  const preview = await importGeographyCatalogueWithStore(mem.store, ADMIN_ID, {
    mode: 'preview',
    geojson: manualGeoJson,
  });
  assert.equal(preview.ok, true);
  assert.equal(mem.getWriteCount(), 0);

  const commit = await importGeographyCatalogueWithStore(mem.store, ADMIN_ID, {
    mode: 'commit',
    confirmImport: true,
    geojson: manualGeoJson,
  });
  assert.equal(commit.ok, true);
  if (commit.ok && commit.commitResult) {
    assert.equal(commit.commitResult.importSource, 'manual_geojson');
    assert.equal(commit.commitResult.wardsCreated, 1);
  }
  assert.equal(mem.wards[0].ward_code, 'KW00101');
  assert.equal(mem.wards[0].inec_ward_code, 'INEC-KW-01');
});

test('8. Security, admin auth, CSRF, zero service_role, fixed endpoint, and UI fallback invariants', () => {
  const importRoute = readProjectFile('src/app/api/admin/geography/import/route.ts');
  const geoRoute = readProjectFile('src/app/api/admin/geography/route.ts');
  const grid3Source = readProjectFile('src/lib/admin/grid3-source.ts');
  const geoLib = readProjectFile('src/lib/admin/geography.ts');
  const importPanel = readProjectFile('src/components/admin/GeographyImportPanel.tsx');

  // Admin auth + CSRF on import route
  assert.ok(importRoute.includes('export async function GET()'));
  assert.ok(importRoute.includes('export async function POST('));
  assert.ok((importRoute.match(/requireAdminSession\(/g) ?? []).length >= 2);
  assert.ok(importRoute.includes('verifyMutationOrigin(request)'));
  assert.ok(importRoute.includes('sanitizeGeoImportPreviewForClient'));

  // Admin auth + bounded pagination on geography route
  assert.ok(geoRoute.includes('requireAdminSession('));
  assert.ok(geoRoute.includes('MAX_GEO_WARDS_PAGE_LIMIT'));
  assert.ok(geoRoute.includes('wardPagination'));

  // Zero service_role usage anywhere in geography modules or routes
  for (const [label, src] of [
    ['import/route.ts', importRoute],
    ['geography/route.ts', geoRoute],
    ['grid3-source.ts', grid3Source],
    ['geography.ts', geoLib],
  ] as const) {
    assert.ok(
      !/(createSupabaseAdminClient|SUPABASE_SERVICE_ROLE_KEY|supabase\/admin)/.test(src),
      `${label} must NEVER use service_role`
    );
  }

  // Zero references to zones/zone_wards/landmarks/fare tables in grid3-source.ts
  assert.ok(
    !/from\(\s*['"](zones|zone_wards|landmarks|directional_route_prices|directional_zone_prices)['"]\s*\)/.test(
      grid3Source
    ),
    'grid3-source.ts must never write to operational zone, landmark, or fare tables'
  );

  // Fixed server-side GRID3 v4.0 endpoint
  assert.ok(
    grid3Source.includes(
      'https://services3.arcgis.com/BU6Aadhn6tbBEdyk/ArcGIS/rest/services/GRID3_NGA_operational_wards_v4_0/FeatureServer/0'
    )
  );

  // UI supports both direct GRID3 (preferred) and manual GeoJSON upload (fallback)
  assert.ok(importPanel.includes('Import directly from GRID3'));
  assert.ok(importPanel.includes('Upload GeoJSON manually'));
  assert.ok(importPanel.includes('Carried-over state notice'));
  assert.ok(importPanel.includes('INT-G3V4-'));
});
