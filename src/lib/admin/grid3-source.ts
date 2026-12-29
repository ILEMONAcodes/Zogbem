import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  GRID3_WARDS_V4_DATASET_DEFAULTS,
  MAX_GEO_IMPORT_FEATURES,
  commitValidatedGeographyPreviewWithStore,
  datasetMetadataSchema,
  type AdminGeographyStoreLike,
  type GeoImportCommitCounts,
  type GeoImportPreviewSummary,
  type GeoImportValidationError,
  type GeographyServiceResult,
  type ParsedLgaImport,
  type ParsedStateImport,
  type ParsedWardImport,
  validateReferenceWardGeometry,
} from '@/lib/admin/geography';

/**
 * Fixed, trusted server-side ArcGIS FeatureServer layer URL for
 * GRID3 NGA - Operational Wards v4.0.
 * Never accept arbitrary provider URLs, SQL where expressions, or endpoints from callers.
 */
export const GRID3_V4_ARCGIS_LAYER_URL =
  'https://services3.arcgis.com/BU6Aadhn6tbBEdyk/ArcGIS/rest/services/GRID3_NGA_operational_wards_v4_0/FeatureServer/0';

export const GRID3_V4_VERSION_TAG = 'v4_0';
export const GRID3_V4_DEFAULT_STATE_CODE = 'KW';

/**
 * Confirmed fields on the live GRID3 NGA Operational Wards v4.0 FeatureServer/0 layer.
 * Note: v4.0 intentionally does NOT expose `wardcode`, `lgacode`, `lganame`, or `statename`.
 */
export const GRID3_V4_OUT_FIELDS = [
  'OBJECTID',
  'country',
  'iso3',
  'state',
  'statecode',
  'lga',
  'lga_alt_names',
  'ward',
  'ward_alt_names',
  'ward_v1_grid3',
  'ward_in_grid3_ward_list',
  'multipart_count',
  'source',
  'date',
  'area_sqkm',
] as const;

/**
 * Required fields that must be advertised by the GRID3 v4.0 layer metadata.
 */
export const GRID3_V4_REQUIRED_LAYER_FIELDS = [
  'OBJECTID',
  'state',
  'statecode',
  'lga',
  'ward',
] as const;

/**
 * Per official GRID3 v4.0 layer metadata:
 * "This release updates the boundaries for 31 states and the FCT.
 *  Benue, Cross River, Ebonyi, Plateau and Taraba are included but have not been updated,
 *  and will be updated in the December release."
 */
export const GRID3_V4_CARRIED_OVER_STATE_CODES = new Set<string>([
  'BE', // Benue
  'CR', // Cross River
  'EB', // Ebonyi
  'PL', // Plateau
  'TA', // Taraba
]);

export const GRID3_V4_CARRIED_OVER_STATE_NAMES = [
  'Benue',
  'Cross River',
  'Ebonyi',
  'Plateau',
  'Taraba',
] as const;

export const GRID3_V4_MAJOR_UPDATE_STATE_CODES = new Set<string>([
  'AK', // Akwa Ibom
  'AN', // Anambra
  'ED', // Edo
  'EK', // Ekiti
  'IM', // Imo
  'LA', // Lagos
  'ON', // Ondo
  'RI', // Rivers
]);

export const GRID3_DIRECT_V4_DATASET_METADATA = {
  datasetKey: GRID3_WARDS_V4_DATASET_DEFAULTS.datasetKey,
  datasetName: GRID3_WARDS_V4_DATASET_DEFAULTS.datasetName,
  datasetVersion: GRID3_WARDS_V4_DATASET_DEFAULTS.datasetVersion,
  sourceName: GRID3_WARDS_V4_DATASET_DEFAULTS.sourceName,
  sourceUrl: GRID3_V4_ARCGIS_LAYER_URL,
  attribution:
    'Center for Integrated Earth System Information (CIESIN), Columbia University (2026). GRID3 NGA - Operational Wards v4.0. New York: Columbia University. https://doi.org/10.7916/3v3g-f998.',
  licenseOrDisclaimer: GRID3_WARDS_V4_DATASET_DEFAULTS.licenseOrDisclaimer,
} as const;

export const GRID3_DEFAULT_PAGE_SIZE = 100;
export const GRID3_MAX_PAGES = 40;
export const GRID3_REQUEST_TIMEOUT_MS = 20_000;
export const GRID3_MAX_ATTEMPTS = 3;
export const GRID3_MAX_RESPONSE_BYTES = 16 * 1024 * 1024; // 16 MiB per page safety cap

const STATE_CODE_REGEX = /^[A-Z]{2,6}$/;
const CATALOGUE_CACHE_TTL_MS = 5 * 60 * 1000;

export interface Grid3LayerMetadata {
  layerName: string;
  geometryType: string;
  objectIdField: string;
  maxRecordCount: number;
  supportsPagination: boolean;
  supportsGeoJson: boolean;
  spatialReferenceWkid: number | null;
  availableFields: string[];
  releaseSummary: string;
  citation: string;
  carriedOverStateNames: string[];
}

export interface Grid3AvailableState {
  stateCode: string;
  stateName: string;
  updatedInV4: boolean;
  majorUpdateInV4: boolean;
  releaseNote: string;
}

export interface Grid3ProviderCatalogResponse {
  provider: 'grid3_arcgis_v4';
  sourceUrl: string;
  dataset: {
    datasetKey: string;
    datasetName: string;
    datasetVersion: string;
    sourceName: string;
    sourceUrl: string;
    attribution: string;
    licenseOrDisclaimer: string;
  };
  layerMetadata: Grid3LayerMetadata;
  states: Grid3AvailableState[];
  defaultStateCode: string;
  carriedOverStates: Array<{ stateCode: string; stateName: string }>;
}

export interface Grid3StateFetchResult {
  state: Grid3AvailableState;
  layerMetadata: Grid3LayerMetadata;
  expectedFeatureCount: number;
  retrievedFeatureCount: number;
  pagesFetched: number;
  pageSizeUsed: number;
  exceededTransferLimitSeen: boolean;
  features: unknown[];
}

export interface Grid3ClientOptions {
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
  timeoutMs?: number;
  maxAttempts?: number;
  pageSize?: number;
  maxPages?: number;
  bypassCache?: boolean;
}

export class Grid3ProviderError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 502) {
    super(message);
    this.name = 'Grid3ProviderError';
    this.code = code;
    this.status = status;
  }
}

let cachedCatalog: { expiresAt: number; value: Grid3ProviderCatalogResponse } | null = null;

export function clearGrid3CatalogCache(): void {
  cachedCatalog = null;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function decodeHtmlToPlainText(raw: string): string {
  return raw
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseCarriedOverStateNamesFromDescription(plainDescription: string): string[] {
  const match = plainDescription.match(
    /([A-Za-z,\s]+?)\s+are included but have not been updated/i
  );
  if (!match?.[1]) {
    return [...GRID3_V4_CARRIED_OVER_STATE_NAMES];
  }
  const parsed = match[1]
    .split(/,|\band\b/i)
    .map((part) => part.trim())
    .filter((part) => part.length >= 2 && part.length <= 40);
  return parsed.length > 0 ? parsed : [...GRID3_V4_CARRIED_OVER_STATE_NAMES];
}

function extractCitationFromDescription(plainDescription: string): string {
  const match = plainDescription.match(
    /Dataset citation:\s*(.+?)(?:Contacts and data queries:|$)/i
  );
  if (match?.[1] && match[1].trim().length >= 20) {
    return match[1].trim().slice(0, 480);
  }
  return GRID3_DIRECT_V4_DATASET_METADATA.attribution;
}

/**
 * Normalizes an administrative name for deterministic internal slug/hash generation.
 */
export function normalizeAdminNameForKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Builds a deterministic, namespaced internal `lga_code` (<= 48 chars, Migration 0012 compliant)
 * derived from the verified `statecode` and normalized LGA name.
 * Clearly prefixed with `INT-LGA-` so it is never mistaken for an official INEC or GRID3 code.
 */
export function buildInternalGrid3LgaCode(stateCode: string, lgaName: string): string {
  const cleanState = stateCode.trim().toUpperCase();
  const normalizedName = normalizeAdminNameForKey(lgaName);
  const slug = normalizedName.replace(/\s+/g, '-').toUpperCase().slice(0, 24).replace(/-+$/, '');
  const hash6 = createHash('sha256')
    .update(`${cleanState}::${normalizedName}`)
    .digest('hex')
    .slice(0, 6)
    .toUpperCase();

  return `INT-LGA-${cleanState}-${slug || 'LGA'}-${hash6}`;
}

/**
 * Builds a deterministic, version-specific internal `ward_code` (<= 64 chars, Migration 0012 compliant)
 * scoped to GRID3 v4.0 and the authoritative source `OBJECTID`.
 * Clearly prefixed with `INT-G3V4-` so it is never mistaken for an official INEC or GRID3 code.
 */
export function buildInternalGrid3V4WardCode(stateCode: string, objectId: number): string {
  const cleanState = stateCode.trim().toUpperCase();
  return `INT-G3V4-${cleanState}-OID-${Math.trunc(objectId)}`;
}

async function fetchArcGisJson(
  url: string,
  options: Grid3ClientOptions = {}
): Promise<unknown> {
  const fetchFn = options.fetchFn ?? fetch;
  const sleepFn = options.sleepFn ?? defaultSleep;
  const timeoutMs = Math.max(1000, options.timeoutMs ?? GRID3_REQUEST_TIMEOUT_MS);
  const maxAttempts = Math.max(1, Math.min(5, options.maxAttempts ?? GRID3_MAX_ATTEMPTS));

  let lastError: Grid3ProviderError | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchFn(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
        },
        cache: 'no-store',
        signal: controller.signal,
      });

      const contentLengthHeader = response.headers.get('content-length');
      if (contentLengthHeader) {
        const declared = Number(contentLengthHeader);
        if (Number.isFinite(declared) && declared > GRID3_MAX_RESPONSE_BYTES) {
          throw new Grid3ProviderError(
            'grid3_response_too_large',
            'GRID3 ArcGIS returned a page exceeding the safe response size limit.',
            502
          );
        }
      }

      if (!response.ok) {
        const retryable = response.status === 429 || response.status >= 500;
        const err = new Grid3ProviderError(
          'grid3_http_error',
          `GRID3 ArcGIS service responded with HTTP ${response.status}.`,
          502
        );
        if (!retryable || attempt >= maxAttempts) {
          throw err;
        }
        lastError = err;
        await sleepFn(attempt === 1 ? 300 : 800);
        continue;
      }

      const rawText = await response.text();
      if (Buffer.byteLength(rawText, 'utf8') > GRID3_MAX_RESPONSE_BYTES) {
        throw new Grid3ProviderError(
          'grid3_response_too_large',
          'GRID3 ArcGIS returned a page exceeding the safe response size limit.',
          502
        );
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        throw new Grid3ProviderError(
          'grid3_invalid_json',
          'GRID3 ArcGIS returned a malformed JSON response.',
          502
        );
      }

      if (
        parsed &&
        typeof parsed === 'object' &&
        !Array.isArray(parsed) &&
        'error' in parsed &&
        (parsed as Record<string, unknown>).error
      ) {
        const errObj = (parsed as Record<string, unknown>).error as Record<string, unknown>;
        const providerMsg =
          typeof errObj?.message === 'string' && errObj.message.trim().length > 0
            ? errObj.message.trim()
            : 'ArcGIS service returned an error.';
        const providerCode = typeof errObj?.code === 'number' ? errObj.code : 500;
        const retryable = providerCode === 429 || providerCode >= 500;
        const err = new Grid3ProviderError(
          'grid3_arcgis_error',
          `GRID3 ArcGIS error: ${providerMsg}`,
          502
        );
        if (!retryable || attempt >= maxAttempts) {
          throw err;
        }
        lastError = err;
        await sleepFn(attempt === 1 ? 300 : 800);
        continue;
      }

      return parsed;
    } catch (err) {
      if (err instanceof Grid3ProviderError) {
        throw err;
      }
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      const wrapped = new Grid3ProviderError(
        isTimeout ? 'grid3_timeout' : 'grid3_network_error',
        isTimeout
          ? 'Timed out waiting for the GRID3 ArcGIS Feature Service.'
          : 'Network error while contacting the GRID3 ArcGIS Feature Service.',
        502
      );
      if (attempt >= maxAttempts) {
        throw wrapped;
      }
      lastError = wrapped;
      await sleepFn(attempt === 1 ? 300 : 800);
    } finally {
      clearTimeout(timer);
    }
  }

  throw (
    lastError ??
    new Grid3ProviderError(
      'grid3_unavailable',
      'Unable to reach the GRID3 ArcGIS Feature Service right now.',
      502
    )
  );
}

/**
 * Parses and validates the ArcGIS FeatureServer/0 layer metadata JSON.
 */
export function parseGrid3LayerMetadata(raw: unknown): Grid3LayerMetadata {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Grid3ProviderError(
      'grid3_invalid_metadata',
      'GRID3 ArcGIS layer metadata response was not a valid JSON object.'
    );
  }
  const record = raw as Record<string, unknown>;
  const layerName =
    typeof record.name === 'string' && record.name.trim().length > 0
      ? record.name.trim()
      : 'GRID3_NGA_operational_wards_v4_0';
  const geometryType = typeof record.geometryType === 'string' ? record.geometryType : '';
  if (geometryType !== 'esriGeometryPolygon') {
    throw new Grid3ProviderError(
      'grid3_invalid_geometry_type',
      `Unexpected GRID3 geometry type "${geometryType || 'unknown'}". Expected esriGeometryPolygon.`
    );
  }

  const objectIdField =
    typeof record.objectIdField === 'string' && record.objectIdField.trim().length > 0
      ? record.objectIdField.trim()
      : 'OBJECTID';

  const rawMaxRecordCount =
    typeof record.maxRecordCount === 'number' && Number.isFinite(record.maxRecordCount)
      ? Math.floor(record.maxRecordCount)
      : 0;
  if (rawMaxRecordCount < 1) {
    throw new Grid3ProviderError(
      'grid3_invalid_metadata',
      'GRID3 ArcGIS layer metadata did not report a valid maxRecordCount.'
    );
  }

  const advancedCaps =
    record.advancedQueryCapabilities &&
    typeof record.advancedQueryCapabilities === 'object' &&
    !Array.isArray(record.advancedQueryCapabilities)
      ? (record.advancedQueryCapabilities as Record<string, unknown>)
      : {};
  const supportsPagination = Boolean(advancedCaps.supportsPagination);
  if (!supportsPagination) {
    throw new Grid3ProviderError(
      'grid3_pagination_unsupported',
      'GRID3 ArcGIS layer does not advertise pagination support.'
    );
  }

  const supportedFormats =
    typeof record.supportedQueryFormats === 'string' ? record.supportedQueryFormats : '';
  const supportsGeoJson = supportedFormats.toLowerCase().includes('geojson');
  if (!supportsGeoJson) {
    throw new Grid3ProviderError(
      'grid3_geojson_unsupported',
      'GRID3 ArcGIS layer does not advertise GeoJSON query support.'
    );
  }

  const rawFields = Array.isArray(record.fields) ? record.fields : [];
  const availableFields: string[] = [];
  const fieldSetLower = new Set<string>();
  for (const field of rawFields) {
    if (field && typeof field === 'object' && typeof (field as { name?: unknown }).name === 'string') {
      const fname = (field as { name: string }).name.trim();
      if (fname) {
        availableFields.push(fname);
        fieldSetLower.add(fname.toLowerCase());
      }
    }
  }

  const missingRequired = GRID3_V4_REQUIRED_LAYER_FIELDS.filter(
    (req) => !fieldSetLower.has(req.toLowerCase())
  );
  if (missingRequired.length > 0) {
    throw new Grid3ProviderError(
      'grid3_schema_mismatch',
      `GRID3 ArcGIS layer is missing expected fields: ${missingRequired.join(', ')}.`
    );
  }

  const extent =
    record.extent && typeof record.extent === 'object' && !Array.isArray(record.extent)
      ? (record.extent as Record<string, unknown>)
      : null;
  const extentSr =
    extent?.spatialReference &&
    typeof extent.spatialReference === 'object' &&
    !Array.isArray(extent.spatialReference)
      ? (extent.spatialReference as Record<string, unknown>)
      : null;
  const spatialReferenceWkid =
    typeof extentSr?.latestWkid === 'number'
      ? extentSr.latestWkid
      : typeof extentSr?.wkid === 'number'
        ? extentSr.wkid
        : null;

  const plainDescription =
    typeof record.description === 'string' ? decodeHtmlToPlainText(record.description) : '';
  const carriedOverStateNames = parseCarriedOverStateNamesFromDescription(plainDescription);
  const citation = extractCitationFromDescription(plainDescription);
  const releaseSummary = plainDescription
    ? plainDescription.split('Download state level data:')[0].trim().slice(0, 480)
    : 'GRID3 NGA Operational Wards v4.0 updates 31 states and FCT; Benue, Cross River, Ebonyi, Plateau, and Taraba are carried over without updates.';

  return {
    layerName,
    geometryType,
    objectIdField,
    maxRecordCount: rawMaxRecordCount,
    supportsPagination,
    supportsGeoJson,
    spatialReferenceWkid,
    availableFields,
    releaseSummary,
    citation,
    carriedOverStateNames,
  };
}

/**
 * Fetches and validates live layer metadata from the fixed GRID3 v4.0 ArcGIS endpoint.
 */
export async function fetchGrid3LayerMetadata(
  options: Grid3ClientOptions = {}
): Promise<Grid3LayerMetadata> {
  const url = `${GRID3_V4_ARCGIS_LAYER_URL}?f=json`;
  const raw = await fetchArcGisJson(url, options);
  return parseGrid3LayerMetadata(raw);
}

/**
 * Parses distinct `(state, statecode)` records returned by the ArcGIS distinct-values query.
 */
export function parseGrid3AvailableStates(
  raw: unknown,
  carriedOverStateNames: readonly string[] = GRID3_V4_CARRIED_OVER_STATE_NAMES
): Grid3AvailableState[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Grid3ProviderError(
      'grid3_invalid_states_response',
      'GRID3 ArcGIS state list response was not a valid JSON object.'
    );
  }
  const features = (raw as { features?: unknown }).features;
  if (!Array.isArray(features) || features.length === 0) {
    throw new Grid3ProviderError(
      'grid3_empty_states_response',
      'GRID3 ArcGIS did not return any available states.'
    );
  }

  const carriedOverNamesLower = new Set(
    carriedOverStateNames.map((n) => n.trim().toLowerCase())
  );
  const statesByCode = new Map<string, Grid3AvailableState>();

  for (const item of features) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const attrs = (item as { attributes?: unknown }).attributes;
    if (!attrs || typeof attrs !== 'object' || Array.isArray(attrs)) continue;
    const rec = attrs as Record<string, unknown>;
    const rawCode = typeof rec.statecode === 'string' ? rec.statecode.trim().toUpperCase() : '';
    const rawName = typeof rec.state === 'string' ? rec.state.trim() : '';

    if (!STATE_CODE_REGEX.test(rawCode) || rawName.length < 2) {
      continue;
    }

    const existing = statesByCode.get(rawCode);
    if (existing) {
      if (existing.stateName.toLowerCase() !== rawName.toLowerCase()) {
        throw new Grid3ProviderError(
          'grid3_ambiguous_state_list',
          `GRID3 provider returned conflicting state names for code "${rawCode}" (${existing.stateName} vs ${rawName}).`
        );
      }
      continue;
    }

    const isCarriedOver =
      GRID3_V4_CARRIED_OVER_STATE_CODES.has(rawCode) ||
      carriedOverNamesLower.has(rawName.toLowerCase());
    const isMajorUpdate = GRID3_V4_MAJOR_UPDATE_STATE_CODES.has(rawCode);

    statesByCode.set(rawCode, {
      stateCode: rawCode,
      stateName: rawName,
      updatedInV4: !isCarriedOver,
      majorUpdateInV4: !isCarriedOver && isMajorUpdate,
      releaseNote: isCarriedOver
        ? 'Included in GRID3 v4.0 without boundary updates (carried over from prior release).'
        : isMajorUpdate
          ? 'Major boundary update in GRID3 v4.0 (aligned to settlements, major roads, and water bodies).'
          : 'Updated in GRID3 v4.0 (October 2026).',
    });
  }

  const list = Array.from(statesByCode.values()).sort((a, b) =>
    a.stateName.localeCompare(b.stateName)
  );
  if (list.length === 0) {
    throw new Grid3ProviderError(
      'grid3_empty_states_response',
      'GRID3 ArcGIS returned no valid state codes.'
    );
  }
  return list;
}

/**
 * Fetches live GRID3 v4.0 metadata and available Nigerian states from the server.
 */
export async function fetchGrid3ProviderCatalog(
  options: Grid3ClientOptions = {}
): Promise<Grid3ProviderCatalogResponse> {
  const canUseCache = !options.bypassCache && !options.fetchFn;
  if (canUseCache && cachedCatalog && Date.now() < cachedCatalog.expiresAt) {
    return cachedCatalog.value;
  }

  const metadata = await fetchGrid3LayerMetadata(options);
  const queryParams = new URLSearchParams({
    where: '1=1',
    outFields: 'state,statecode',
    returnGeometry: 'false',
    returnDistinctValues: 'true',
    orderByFields: 'state ASC',
    f: 'json',
  });
  const statesRaw = await fetchArcGisJson(
    `${GRID3_V4_ARCGIS_LAYER_URL}/query?${queryParams.toString()}`,
    options
  );
  const states = parseGrid3AvailableStates(statesRaw, metadata.carriedOverStateNames);

  const defaultStateCode = states.some((s) => s.stateCode === GRID3_V4_DEFAULT_STATE_CODE)
    ? GRID3_V4_DEFAULT_STATE_CODE
    : states[0].stateCode;

  const carriedOverStates = states
    .filter((s) => !s.updatedInV4)
    .map((s) => ({ stateCode: s.stateCode, stateName: s.stateName }));

  const catalog: Grid3ProviderCatalogResponse = {
    provider: 'grid3_arcgis_v4',
    sourceUrl: GRID3_V4_ARCGIS_LAYER_URL,
    dataset: {
      ...GRID3_DIRECT_V4_DATASET_METADATA,
      attribution: metadata.citation || GRID3_DIRECT_V4_DATASET_METADATA.attribution,
    },
    layerMetadata: metadata,
    states,
    defaultStateCode,
    carriedOverStates,
  };

  if (canUseCache) {
    cachedCatalog = {
      expiresAt: Date.now() + CATALOGUE_CACHE_TTL_MS,
      value: catalog,
    };
  }

  return catalog;
}

/**
 * Safely constructs the ArcGIS `where` clause for a single provider-verified `statecode`.
 * Never accepts arbitrary user SQL expressions.
 */
export function buildVerifiedStateWhereClause(verifiedStateCode: string): string {
  const normalized = verifiedStateCode.trim().toUpperCase();
  if (!STATE_CODE_REGEX.test(normalized)) {
    throw new Grid3ProviderError(
      'invalid_state_code',
      'Invalid Nigerian state code for GRID3 query.',
      400
    );
  }
  return `statecode='${normalized}'`;
}

function detectExceededTransferLimit(pageJson: Record<string, unknown>): boolean {
  if (pageJson.exceededTransferLimit === true) {
    return true;
  }
  if (
    pageJson.properties &&
    typeof pageJson.properties === 'object' &&
    !Array.isArray(pageJson.properties) &&
    (pageJson.properties as Record<string, unknown>).exceededTransferLimit === true
  ) {
    return true;
  }
  return false;
}

/**
 * Retrieves every matching ward feature for a single verified state from the fixed
 * GRID3 v4.0 ArcGIS FeatureServer using deterministic `OBJECTID ASC` pagination,
 * honoring `maxRecordCount` and `exceededTransferLimit`, and failing safely on
 * incomplete pages or count mismatches.
 */
export async function fetchGrid3StateWards(
  requestedStateCode: string,
  options: Grid3ClientOptions = {}
): Promise<Grid3StateFetchResult> {
  const normalizedRequested = requestedStateCode.trim().toUpperCase();
  if (!STATE_CODE_REGEX.test(normalizedRequested)) {
    throw new Grid3ProviderError(
      'invalid_state_code',
      'Select a valid Nigerian state code before querying GRID3.',
      400
    );
  }

  const catalog = await fetchGrid3ProviderCatalog(options);
  const verifiedState = catalog.states.find(
    (s) => s.stateCode === normalizedRequested
  );
  if (!verifiedState) {
    throw new Grid3ProviderError(
      'unsupported_state_code',
      `State code "${normalizedRequested}" is not available in the GRID3 NGA Operational Wards v4.0 service.`,
      400
    );
  }

  const whereClause = buildVerifiedStateWhereClause(verifiedState.stateCode);

  // 1. Fetch exact authoritative feature count for this state so incomplete transfers are detected
  const countParams = new URLSearchParams({
    where: whereClause,
    returnCountOnly: 'true',
    f: 'json',
  });
  const countRaw = await fetchArcGisJson(
    `${GRID3_V4_ARCGIS_LAYER_URL}/query?${countParams.toString()}`,
    options
  );
  const expectedFeatureCount =
    countRaw &&
    typeof countRaw === 'object' &&
    !Array.isArray(countRaw) &&
    typeof (countRaw as { count?: unknown }).count === 'number' &&
    Number.isInteger((countRaw as { count: number }).count) &&
    (countRaw as { count: number }).count >= 0
      ? (countRaw as { count: number }).count
      : -1;

  if (expectedFeatureCount < 0) {
    throw new Grid3ProviderError(
      'grid3_invalid_count',
      `GRID3 ArcGIS did not return a valid feature count for ${verifiedState.stateName}.`
    );
  }
  if (expectedFeatureCount === 0) {
    throw new Grid3ProviderError(
      'grid3_empty_state',
      `GRID3 ArcGIS returned zero wards for ${verifiedState.stateName} (${verifiedState.stateCode}).`,
      404
    );
  }
  if (expectedFeatureCount > MAX_GEO_IMPORT_FEATURES) {
    throw new Grid3ProviderError(
      'grid3_state_exceeds_limit',
      `${verifiedState.stateName} reports ${expectedFeatureCount} wards, exceeding the single-import safety limit of ${MAX_GEO_IMPORT_FEATURES}.`,
      422
    );
  }

  const requestedPageSize = options.pageSize ?? GRID3_DEFAULT_PAGE_SIZE;
  const pageSize = Math.max(
    1,
    Math.min(catalog.layerMetadata.maxRecordCount, requestedPageSize)
  );
  const maxPages = Math.max(1, Math.min(100, options.maxPages ?? GRID3_MAX_PAGES));
  const outFields = GRID3_V4_OUT_FIELDS.join(',');

  const features: unknown[] = [];
  let offset = 0;
  let pagesFetched = 0;
  let exceededTransferLimitSeen = false;

  while (true) {
    if (pagesFetched >= maxPages) {
      throw new Grid3ProviderError(
        'grid3_pagination_limit_exceeded',
        `Stopped retrieving ${verifiedState.stateName} after ${maxPages} pages to prevent an unbounded transfer.`
      );
    }

    const pageParams = new URLSearchParams({
      where: whereClause,
      outFields,
      returnGeometry: 'true',
      outSR: '4326',
      geometryPrecision: '6',
      orderByFields: `${catalog.layerMetadata.objectIdField} ASC`,
      resultOffset: String(offset),
      resultRecordCount: String(pageSize),
      f: 'geojson',
    });

    const pageRaw = await fetchArcGisJson(
      `${GRID3_V4_ARCGIS_LAYER_URL}/query?${pageParams.toString()}`,
      options
    );

    if (!pageRaw || typeof pageRaw !== 'object' || Array.isArray(pageRaw)) {
      throw new Grid3ProviderError(
        'grid3_invalid_page',
        `GRID3 ArcGIS returned a malformed page at offset ${offset}.`
      );
    }

    const pageObj = pageRaw as Record<string, unknown>;
    if (pageObj.type !== 'FeatureCollection' || !Array.isArray(pageObj.features)) {
      throw new Grid3ProviderError(
        'grid3_invalid_geojson_page',
        `GRID3 ArcGIS page at offset ${offset} was not a valid GeoJSON FeatureCollection.`
      );
    }

    pagesFetched += 1;
    const pageFeatures = pageObj.features;
    const exceeded = detectExceededTransferLimit(pageObj);
    if (exceeded) {
      exceededTransferLimitSeen = true;
    }

    if (pageFeatures.length === 0) {
      if (exceeded || features.length < expectedFeatureCount) {
        throw new Grid3ProviderError(
          'grid3_incomplete_transfer',
          `GRID3 ArcGIS returned an empty page at offset ${offset} after ${features.length} of ${expectedFeatureCount} expected wards for ${verifiedState.stateName}.`
        );
      }
      break;
    }

    features.push(...pageFeatures);
    offset += pageFeatures.length;

    if (features.length > expectedFeatureCount) {
      throw new Grid3ProviderError(
        'grid3_inconsistent_transfer',
        `GRID3 ArcGIS returned more features (${features.length}) than the reported count (${expectedFeatureCount}) for ${verifiedState.stateName}.`
      );
    }

    if (exceeded) {
      continue;
    }

    if (features.length >= expectedFeatureCount) {
      break;
    }

    // Provider returned fewer than expected without exceededTransferLimit -> incomplete page
    throw new Grid3ProviderError(
      'grid3_incomplete_transfer',
      `GRID3 ArcGIS transfer for ${verifiedState.stateName} ended prematurely at ${features.length} of ${expectedFeatureCount} expected wards.`
    );
  }

  if (features.length !== expectedFeatureCount) {
    throw new Grid3ProviderError(
      'grid3_incomplete_transfer',
      `Retrieved ${features.length} wards for ${verifiedState.stateName}, but GRID3 reported ${expectedFeatureCount}.`
    );
  }

  return {
    state: verifiedState,
    layerMetadata: catalog.layerMetadata,
    expectedFeatureCount,
    retrievedFeatureCount: features.length,
    pagesFetched,
    pageSizeUsed: pageSize,
    exceededTransferLimitSeen,
    features,
  };
}

function readOptionalTrimmedString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function readPositiveInteger(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) {
    return value;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (Number.isSafeInteger(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return null;
}

function readOptionalFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  return null;
}

/**
 * Normalizes and validates raw GRID3 NGA Operational Wards v4.0 GeoJSON features
 * into the existing ZOGBEM `GeoImportPreviewSummary` model without writing to the database.
 *
 * Key v4.0 mapping guarantees:
 * - Uses actual v4.0 fields: OBJECTID, state, statecode, lga, ward, plus alt names & metadata.
 * - Never fabricates official INEC/GRID3 codes; leaves `inecWardCode` null.
 * - Generates deterministic namespaced internal `lgaCode` (`INT-LGA-<STATE>-<SLUG>-<HASH6>`)
 *   and version-specific internal `wardCode` (`INT-G3V4-<STATE>-OID-<OBJECTID>`).
 * - Preserves original `OBJECTID` in `sourceIdentifier`.
 * - Flags missing attributes, unexpected state codes, duplicate source identifiers,
 *   ambiguous administrative name mappings, and invalid geometries in preview errors.
 */
export function normalizeAndValidateGrid3V4Features(params: {
  features: unknown[];
  expectedState: Grid3AvailableState;
  datasetVersion?: string;
  pagesFetched?: number;
  expectedFeatureCount?: number;
}): GeoImportPreviewSummary {
  const { features, expectedState } = params;
  const errors: GeoImportValidationError[] = [];
  const statesByCode = new Map<string, ParsedStateImport>();
  const lgasByCode = new Map<string, ParsedLgaImport>();
  const lgaCanonicalRawNameByCode = new Map<string, string>();
  const stateCanonicalNameByCode = new Map<string, string>();
  const wards: ParsedWardImport[] = [];
  const seenWardCodes = new Set<string>();
  const duplicateWardCodesSet = new Set<string>();
  const seenSourceIdentifiers = new Set<string>();
  const duplicateSourceIdentifiersSet = new Set<string>();
  const ambiguousRelationshipsSet = new Set<string>();

  let validGeometryCount = 0;
  let invalidGeometryCount = 0;

  if (!Array.isArray(features) || features.length === 0) {
    return {
      valid: false,
      totalFeatures: 0,
      validFeatureCount: 0,
      invalidFeatureCount: 0,
      validGeometryCount: 0,
      invalidGeometryCount: 0,
      states: [],
      lgas: [],
      wards: [],
      duplicateWardCodes: [],
      duplicateSourceIdentifiers: [],
      ambiguousRelationships: [],
      selectedState: {
        stateCode: expectedState.stateCode,
        stateName: expectedState.stateName,
        updatedInV4: expectedState.updatedInV4,
        releaseNote: expectedState.releaseNote,
      },
      datasetVersion:
        params.datasetVersion ?? GRID3_DIRECT_V4_DATASET_METADATA.datasetVersion,
      importSource: 'grid3_arcgis_v4',
      pagesFetched: params.pagesFetched ?? 0,
      expectedFeatureCount: params.expectedFeatureCount ?? 0,
      errors: [
        {
          featureIndex: null,
          wardCode: null,
          message: `No GRID3 v4.0 ward features were returned for ${expectedState.stateName}.`,
        },
      ],
    };
  }

  for (let i = 0; i < features.length; i += 1) {
    const rawFeature = features[i];
    if (!rawFeature || typeof rawFeature !== 'object' || Array.isArray(rawFeature)) {
      invalidGeometryCount += 1;
      errors.push({
        featureIndex: i,
        wardCode: null,
        message: `Feature #${i + 1} is not a valid GeoJSON Feature object.`,
      });
      continue;
    }

    const feature = rawFeature as Record<string, unknown>;
    if (feature.type !== 'Feature') {
      invalidGeometryCount += 1;
      errors.push({
        featureIndex: i,
        wardCode: null,
        message: `Feature #${i + 1} must have "type": "Feature".`,
      });
      continue;
    }

    const props =
      feature.properties &&
      typeof feature.properties === 'object' &&
      !Array.isArray(feature.properties)
        ? (feature.properties as Record<string, unknown>)
        : null;

    if (!props) {
      invalidGeometryCount += 1;
      errors.push({
        featureIndex: i,
        wardCode: null,
        message: `Feature #${i + 1} is missing its properties object.`,
      });
      continue;
    }

    const objectId =
      readPositiveInteger(props.OBJECTID) ??
      readPositiveInteger(props.objectid) ??
      readPositiveInteger(feature.id);
    const stateName = readOptionalTrimmedString(props.state);
    const rawStateCode = readOptionalTrimmedString(props.statecode);
    const stateCode = rawStateCode ? rawStateCode.toUpperCase() : null;
    const lgaName = readOptionalTrimmedString(props.lga);
    const wardName = readOptionalTrimmedString(props.ward);

    const geometryValidation = validateReferenceWardGeometry(feature.geometry);
    if (geometryValidation.ok) {
      validGeometryCount += 1;
    } else {
      invalidGeometryCount += 1;
    }

    const missingFields: string[] = [];
    if (!objectId) missingFields.push('OBJECTID');
    if (!stateCode) missingFields.push('statecode');
    if (!stateName) missingFields.push('state');
    if (!lgaName) missingFields.push('lga');
    if (!wardName) missingFields.push('ward');

    if (missingFields.length > 0) {
      const msg = `Feature #${i + 1}${objectId ? ` (OBJECTID ${objectId})` : ''} is missing required GRID3 v4.0 fields: ${missingFields.join(', ')}.`;
      ambiguousRelationshipsSet.add(msg);
      errors.push({
        featureIndex: i,
        wardCode: null,
        message: msg,
      });
      continue;
    }

    // All required fields are non-null past this point
    const safeObjectId = objectId as number;
    const safeStateCode = stateCode as string;
    const safeStateName = stateName as string;
    const safeLgaName = lgaName as string;
    const safeWardName = wardName as string;
    const sourceIdentifier = String(safeObjectId);

    if (safeStateCode !== expectedState.stateCode) {
      const msg = `Feature #${i + 1} (OBJECTID ${sourceIdentifier}) returned statecode "${safeStateCode}" instead of expected "${expectedState.stateCode}".`;
      ambiguousRelationshipsSet.add(msg);
      errors.push({
        featureIndex: i,
        wardCode: null,
        message: msg,
      });
      continue;
    }

    const existingStateName = stateCanonicalNameByCode.get(safeStateCode);
    if (existingStateName && existingStateName !== safeStateName) {
      const msg = `Ambiguous state name for statecode "${safeStateCode}": "${existingStateName}" vs "${safeStateName}" (OBJECTID ${sourceIdentifier}).`;
      ambiguousRelationshipsSet.add(msg);
      errors.push({
        featureIndex: i,
        wardCode: null,
        message: msg,
      });
      continue;
    }
    stateCanonicalNameByCode.set(safeStateCode, safeStateName);

    const internalLgaCode = buildInternalGrid3LgaCode(safeStateCode, safeLgaName);
    const existingLgaName = lgaCanonicalRawNameByCode.get(internalLgaCode);
    if (existingLgaName && existingLgaName !== safeLgaName) {
      const msg = `Ambiguous LGA naming in ${safeStateName}: "${existingLgaName}" and "${safeLgaName}" normalize to the same internal LGA key (OBJECTID ${sourceIdentifier}).`;
      ambiguousRelationshipsSet.add(msg);
      errors.push({
        featureIndex: i,
        wardCode: null,
        message: msg,
      });
      continue;
    }
    lgaCanonicalRawNameByCode.set(internalLgaCode, safeLgaName);

    const internalWardCode = buildInternalGrid3V4WardCode(safeStateCode, safeObjectId);

    if (seenSourceIdentifiers.has(sourceIdentifier) || seenWardCodes.has(internalWardCode)) {
      duplicateSourceIdentifiersSet.add(sourceIdentifier);
      duplicateWardCodesSet.add(internalWardCode);
      errors.push({
        featureIndex: i,
        wardCode: internalWardCode,
        message: `Duplicate GRID3 OBJECTID "${sourceIdentifier}" detected in feature #${i + 1}.`,
      });
      continue;
    }

    if (!geometryValidation.ok || !geometryValidation.geometry || !geometryValidation.bbox) {
      errors.push({
        featureIndex: i,
        wardCode: internalWardCode,
        message: `Feature #${i + 1} (${safeWardName} / OBJECTID ${sourceIdentifier}) has invalid geometry: ${geometryValidation.error}`,
      });
      continue;
    }

    seenSourceIdentifiers.add(sourceIdentifier);
    seenWardCodes.add(internalWardCode);

    if (!statesByCode.has(safeStateCode)) {
      statesByCode.set(safeStateCode, {
        stateCode: safeStateCode,
        name: safeStateName,
        sourceIdentifier: safeStateCode,
      });
    }

    if (!lgasByCode.has(internalLgaCode)) {
      lgasByCode.set(internalLgaCode, {
        lgaCode: internalLgaCode,
        stateCode: safeStateCode,
        name: safeLgaName,
        // GRID3 v4.0 does not publish an official LGA code in this layer
        sourceIdentifier: null,
      });
    }

    const sourceProperties: Record<string, unknown> = {
      OBJECTID: safeObjectId,
      country: readOptionalTrimmedString(props.country) ?? 'Nigeria',
      iso3: readOptionalTrimmedString(props.iso3) ?? 'NGA',
      state: safeStateName,
      statecode: safeStateCode,
      lga: safeLgaName,
      lga_alt_names: readOptionalTrimmedString(props.lga_alt_names),
      ward: safeWardName,
      ward_alt_names: readOptionalTrimmedString(props.ward_alt_names),
      ward_v1_grid3: readOptionalTrimmedString(props.ward_v1_grid3),
      ward_in_grid3_ward_list: readOptionalFiniteNumber(props.ward_in_grid3_ward_list),
      multipart_count: readOptionalFiniteNumber(props.multipart_count),
      source: readOptionalTrimmedString(props.source),
      date: readOptionalTrimmedString(props.date),
      area_sqkm: readOptionalFiniteNumber(props.area_sqkm),
      identifier_scheme: 'internal_generated_grid3_v4_0',
      has_official_ward_code: false,
      has_official_lga_code: false,
    };

    wards.push({
      featureIndex: i,
      wardCode: internalWardCode,
      lgaCode: internalLgaCode,
      stateCode: safeStateCode,
      name: safeWardName,
      // Explicitly null: GRID3 v4.0 does not supply a genuine INEC ward code field
      inecWardCode: null,
      sourceIdentifier,
      boundaryGeojson: geometryValidation.geometry,
      bbox: geometryValidation.bbox,
      sourceProperties,
    });
  }

  const duplicateWardCodes = Array.from(duplicateWardCodesSet);
  const duplicateSourceIdentifiers = Array.from(duplicateSourceIdentifiersSet);
  const ambiguousRelationships = Array.from(ambiguousRelationshipsSet);
  const invalidFeatureCount = features.length - wards.length;

  return {
    valid: errors.length === 0 && wards.length > 0,
    totalFeatures: features.length,
    validFeatureCount: wards.length,
    invalidFeatureCount,
    validGeometryCount,
    invalidGeometryCount,
    states: Array.from(statesByCode.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    ),
    lgas: Array.from(lgasByCode.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    ),
    wards: wards.sort((a, b) => a.name.localeCompare(b.name)),
    duplicateWardCodes,
    duplicateSourceIdentifiers,
    ambiguousRelationships,
    selectedState: {
      stateCode: expectedState.stateCode,
      stateName: expectedState.stateName,
      updatedInV4: expectedState.updatedInV4,
      releaseNote: expectedState.releaseNote,
    },
    datasetVersion:
      params.datasetVersion ?? GRID3_DIRECT_V4_DATASET_METADATA.datasetVersion,
    importSource: 'grid3_arcgis_v4',
    pagesFetched: params.pagesFetched ?? 0,
    expectedFeatureCount: params.expectedFeatureCount ?? features.length,
    errors,
  };
}

/**
 * Strict request schema for direct GRID3 NGA Operational Wards v4.0 state imports.
 * Rejects any unexpected properties (such as caller-supplied URLs, SQL where clauses,
 * or arbitrary endpoint overrides) via `.strict()`.
 */
export const grid3DirectImportRequestSchema = z
  .object({
    source: z.literal('grid3_arcgis_v4'),
    mode: z.enum(['preview', 'commit']),
    confirmImport: z.boolean().optional(),
    stateCode: z
      .string()
      .trim()
      .transform((val) => val.toUpperCase())
      .refine((val) => STATE_CODE_REGEX.test(val), {
        message: 'State code must be a valid 2-to-6 letter Nigerian state code (e.g. KW).',
      }),
  })
  .strict();

export type Grid3DirectImportRequest = z.infer<typeof grid3DirectImportRequestSchema>;

/**
 * End-to-end server-side direct GRID3 v4.0 state importer supporting:
 * - `mode: "preview"`: fetches live state wards from the fixed GRID3 ArcGIS FeatureServer,
 *   normalizes and validates every feature, and performs ZERO database writes.
 * - `mode: "commit"`: requires `confirmImport: true`, re-fetches and validates from the fixed
 *   GRID3 source, idempotently upserts `geo_datasets` -> `geo_states` -> `geo_lgas` -> `geo_wards`
 *   using the authenticated admin's ordinary session-bound store, logs an audit entry,
 *   and NEVER creates or activates any ZOGBEM service zone.
 */
export async function importGrid3StateWithStore(
  store: AdminGeographyStoreLike,
  adminProfileId: string,
  rawPayload: unknown,
  clientOptions: Grid3ClientOptions = {}
): Promise<
  GeographyServiceResult<{
    mode: 'preview' | 'commit';
    preview: GeoImportPreviewSummary;
    commitResult?: GeoImportCommitCounts;
  }>
> {
  const parsedRequest = grid3DirectImportRequestSchema.safeParse(rawPayload);
  if (!parsedRequest.success) {
    const firstIssue = parsedRequest.error.issues[0];
    return {
      ok: false,
      status: 400,
      code: 'invalid_grid3_import_payload',
      error:
        firstIssue?.message ||
        'Invalid direct GRID3 import request. Provide only source, mode, stateCode, and confirmImport.',
    };
  }

  let fetched: Grid3StateFetchResult;
  try {
    fetched = await fetchGrid3StateWards(parsedRequest.data.stateCode, clientOptions);
  } catch (err) {
    if (err instanceof Grid3ProviderError) {
      return {
        ok: false,
        status: err.status,
        code: err.code,
        error: err.message,
      };
    }
    return {
      ok: false,
      status: 502,
      code: 'grid3_provider_error',
      error: 'Unable to retrieve state ward data from the GRID3 ArcGIS Feature Service.',
    };
  }

  const preview = normalizeAndValidateGrid3V4Features({
    features: fetched.features,
    expectedState: fetched.state,
    datasetVersion: GRID3_DIRECT_V4_DATASET_METADATA.datasetVersion,
    pagesFetched: fetched.pagesFetched,
    expectedFeatureCount: fetched.expectedFeatureCount,
  });

  // Preview mode performs zero database writes
  if (parsedRequest.data.mode === 'preview') {
    return {
      ok: true,
      status: 200,
      mode: 'preview',
      preview,
    };
  }

  const datasetMeta = datasetMetadataSchema.parse({
    ...GRID3_DIRECT_V4_DATASET_METADATA,
    attribution:
      fetched.layerMetadata.citation || GRID3_DIRECT_V4_DATASET_METADATA.attribution,
  });

  return commitValidatedGeographyPreviewWithStore({
    store,
    adminProfileId,
    datasetMeta,
    preview,
    confirmImport: parsedRequest.data.confirmImport,
    importSource: 'grid3_arcgis_v4',
    auditExtras: {
      selected_state_code: fetched.state.stateCode,
      selected_state_name: fetched.state.stateName,
      updated_in_v4: fetched.state.updatedInV4,
      expected_feature_count: fetched.expectedFeatureCount,
      retrieved_feature_count: fetched.retrievedFeatureCount,
      pages_fetched: fetched.pagesFetched,
      page_size_used: fetched.pageSizeUsed,
      grid3_source_url: GRID3_V4_ARCGIS_LAYER_URL,
      identifier_scheme: 'internal_generated_grid3_v4_0',
    },
  });
}

