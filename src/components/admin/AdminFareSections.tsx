'use client';

import { useState, type FormEvent } from 'react';
import { ArrowRight, Plus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { FilterToolbar } from '@/components/ui/FilterToolbar';
import { FormField } from '@/components/ui/FormField';
import { NoticeBanner } from '@/components/ui/NoticeBanner';
import { SegmentedToggle } from '@/components/ui/SegmentedToggle';
import { SlideOverDrawer } from '@/components/ui/SlideOverDrawer';
import { StatusTag } from '@/components/ui/StatusTag';
import { SurfaceCard } from '@/components/ui/SurfaceCard';
import {
  formatAdminNaira,
  type AdminRouteFareRow,
  type AdminSectionId,
  type AdminZoneFareRow,
} from '@/components/admin/types';

interface AdminRouteFaresSectionProps {
  routePricesCount: number;
  routeFares: AdminRouteFareRow[];
  onSwitchSection: (section: Extract<AdminSectionId, 'route-fares' | 'zone-fares'>) => void;
}

/**
 * A07 — Directional Route Fares (A -> B stored independently from B -> A).
 */
export function AdminRouteFaresSection({
  routePricesCount,
  routeFares,
  onSwitchSection,
}: AdminRouteFaresSectionProps) {
  const [search, setSearch] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [minFare, setMinFare] = useState('');
  const [recFare, setRecFare] = useState('');
  const [maxFare, setMaxFare] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [backendNotice, setBackendNotice] = useState<string | null>(null);

  const filtered = routeFares.filter((row) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      row.originLandmarkName.toLowerCase().includes(q) ||
      row.destinationLandmarkName.toLowerCase().includes(q)
    );
  });

  function handleSave(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setBackendNotice(null);
    if (origin.trim().toLowerCase() === destination.trim().toLowerCase()) {
      setFormError('Origin and destination landmarks must be distinct.');
      return;
    }
    const min = Number.parseInt(minFare, 10);
    const rec = Number.parseInt(recFare, 10);
    const max = Number.parseInt(maxFare, 10);
    if (!Number.isFinite(min) || !Number.isFinite(rec) || !Number.isFinite(max) || min <= 0) {
      setFormError('Enter valid positive whole NGN amounts for min, recommended, and max.');
      return;
    }
    if (!(min <= rec && rec <= max)) {
      setFormError('Fare bounds must satisfy Minimum <= Recommended <= Maximum.');
      return;
    }
    setBackendNotice(
      'Saving directional route fares requires the Stage 2 admin pricing CRUD API. No database row was written.'
    );
  }

  const columns: DataTableColumn<AdminRouteFareRow>[] = [
    {
      key: 'direction',
      header: 'Directional Route (A → B)',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1.5 font-medium text-ink">
          <span>{row.originLandmarkName}</span>
          <ArrowRight className="h-3.5 w-3.5 text-brand-amber" aria-hidden="true" />
          <span>{row.destinationLandmarkName}</span>
        </div>
      ),
    },
    {
      key: 'min',
      header: 'Min (NGN)',
      align: 'right',
      render: (row) => formatAdminNaira(row.minFareNgn),
    },
    {
      key: 'rec',
      header: 'Recommended',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-brand-navy">
          {formatAdminNaira(row.recommendedFareNgn)}
        </span>
      ),
    },
    {
      key: 'max',
      header: 'Max (NGN)',
      align: 'right',
      render: (row) => formatAdminNaira(row.maxFareNgn),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <StatusTag tone={row.isActive ? 'success' : 'neutral'}>
          {row.isActive ? 'Active' : 'Inactive'}
        </StatusTag>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
            Indicative Fare Guidance ({routePricesCount} active)
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink">
            Directional Route Fares
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Landmark-to-landmark NGN guidance ranges. Direction A → B is stored independently from B → A.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <SegmentedToggle<'route-fares' | 'zone-fares'>
            ariaLabel="Switch fare guidance table"
            size="sm"
            value="route-fares"
            onChange={onSwitchSection}
            options={[
              { value: 'route-fares', label: 'Route Fares' },
              { value: 'zone-fares', label: 'Zone Fares' },
            ]}
          />
          <Button
            variant="accent"
            onClick={() => {
              setFormError(null);
              setBackendNotice(null);
              setDrawerOpen(true);
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add route fare</span>
          </Button>
        </div>
      </div>

      <NoticeBanner tone="warning" title="Asymmetric directional pricing (A → B ≠ B → A)">
        PostgreSQL enforces unique directional pairs (<code className="font-mono text-xs">origin_landmark_id, destination_landmark_id</code>) and checks <code className="font-mono text-xs">min &lt;= recommended &lt;= max</code>.
      </NoticeBanner>

      <SurfaceCard padded={false}>
        <div className="border-b border-hairline p-4 sm:p-5">
          <FilterToolbar
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search origin or destination landmark..."
          />
        </div>
        <DataTable
          columns={columns}
          rows={filtered}
          rowKey={(row) => row.id}
          emptyTitle="No directional route fares configured yet"
          emptyDescription="Zero fabricated fare records are seeded. Create verified landmarks first, then configure directional NGN guidance bounds once the Stage 2 pricing API is enabled."
        />
      </SurfaceCard>

      <SlideOverDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Add directional route fare"
        subtitle="Origin Landmark → Destination Landmark · Whole NGN"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <FormField
            id="route-origin"
            label="Origin landmark"
            required
            value={origin}
            onChange={(e) => setOrigin(e.target.value)}
            placeholder="Select or enter verified origin landmark"
          />
          <FormField
            id="route-dest"
            label="Destination landmark"
            required
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
            placeholder="Must differ from origin landmark"
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FormField
              id="route-min"
              label="Min (₦)"
              inputMode="numeric"
              required
              value={minFare}
              onChange={(e) => setMinFare(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="0"
            />
            <FormField
              id="route-rec"
              label="Recommended (₦)"
              inputMode="numeric"
              required
              value={recFare}
              onChange={(e) => setRecFare(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="0"
            />
            <FormField
              id="route-max"
              label="Max (₦)"
              inputMode="numeric"
              required
              value={maxFare}
              onChange={(e) => setMaxFare(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="0"
            />
          </div>
          {formError && (
            <NoticeBanner tone="danger" title="Validation error">
              {formError}
            </NoticeBanner>
          )}
          {backendNotice && (
            <NoticeBanner tone="warning" title="Admin pricing API pending">
              {backendNotice}
            </NoticeBanner>
          )}
          <Button type="submit" variant="accent" size="lg" fullWidth>
            Save route fare
          </Button>
        </form>
      </SlideOverDrawer>
    </div>
  );
}

interface AdminZoneFaresSectionProps {
  zonePricesCount: number;
  zoneFares: AdminZoneFareRow[];
  onSwitchSection: (section: Extract<AdminSectionId, 'route-fares' | 'zone-fares'>) => void;
}

/**
 * A08 — Zone-Based Fares aligned to PostgreSQL directional_zone_prices
 * (Origin Zone -> Destination Zone + min/recommended/max NGN).
 */
export function AdminZoneFaresSection({
  zonePricesCount,
  zoneFares,
  onSwitchSection,
}: AdminZoneFaresSectionProps) {
  const [search, setSearch] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [originZone, setOriginZone] = useState('');
  const [destZone, setDestZone] = useState('');
  const [minFare, setMinFare] = useState('');
  const [recFare, setRecFare] = useState('');
  const [maxFare, setMaxFare] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [backendNotice, setBackendNotice] = useState<string | null>(null);

  const filtered = zoneFares.filter((row) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      row.originZoneName.toLowerCase().includes(q) ||
      row.destinationZoneName.toLowerCase().includes(q)
    );
  });

  function handleSave(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setBackendNotice(null);
    const min = Number.parseInt(minFare, 10);
    const rec = Number.parseInt(recFare, 10);
    const max = Number.parseInt(maxFare, 10);
    if (!Number.isFinite(min) || !Number.isFinite(rec) || !Number.isFinite(max) || min <= 0) {
      setFormError('Enter valid positive whole NGN amounts.');
      return;
    }
    if (!(min <= rec && rec <= max)) {
      setFormError('Zone fare bounds must satisfy Minimum <= Recommended <= Maximum.');
      return;
    }
    setBackendNotice(
      'Saving directional zone fares requires the Stage 2 admin pricing CRUD API. No database row was written.'
    );
  }

  const columns: DataTableColumn<AdminZoneFareRow>[] = [
    {
      key: 'zones',
      header: 'Directional Zone Pair (Origin → Destination)',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1.5 font-medium text-ink">
          <span>{row.originZoneName}</span>
          <ArrowRight className="h-3.5 w-3.5 text-brand-amber" aria-hidden="true" />
          <span>{row.destinationZoneName}</span>
        </div>
      ),
    },
    {
      key: 'min',
      header: 'Min (NGN)',
      align: 'right',
      render: (row) => formatAdminNaira(row.minFareNgn),
    },
    {
      key: 'rec',
      header: 'Recommended',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-brand-navy">
          {formatAdminNaira(row.recommendedFareNgn)}
        </span>
      ),
    },
    {
      key: 'max',
      header: 'Max (NGN)',
      align: 'right',
      render: (row) => formatAdminNaira(row.maxFareNgn),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <StatusTag tone={row.isActive ? 'success' : 'neutral'}>
          {row.isActive ? 'Active' : 'Inactive'}
        </StatusTag>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
            Fallback Zone Pricing ({zonePricesCount} active)
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink">
            Zone-Based Fares
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Directional origin-zone to destination-zone fallback guidance when no exact landmark route fare exists.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <SegmentedToggle<'route-fares' | 'zone-fares'>
            ariaLabel="Switch fare guidance table"
            size="sm"
            value="zone-fares"
            onChange={onSwitchSection}
            options={[
              { value: 'route-fares', label: 'Route Fares' },
              { value: 'zone-fares', label: 'Zone Fares' },
            ]}
          />
          <Button
            variant="accent"
            onClick={() => {
              setFormError(null);
              setBackendNotice(null);
              setDrawerOpen(true);
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add zone fare</span>
          </Button>
        </div>
      </div>

      <NoticeBanner tone="info" title="Schema-aligned directional zone pairs">
        Zone fares use directional pairs (<code className="font-mono text-xs">origin_zone_id → destination_zone_id</code>) with explicit Min, Recommended, and Max NGN guidance bounds.
      </NoticeBanner>

      <SurfaceCard padded={false}>
        <div className="border-b border-hairline p-4 sm:p-5">
          <FilterToolbar
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search origin or destination zone..."
          />
        </div>
        <DataTable
          columns={columns}
          rows={filtered}
          rowKey={(row) => row.id}
          emptyTitle="No directional zone fares configured yet"
          emptyDescription="Zero fabricated zone fares are seeded. Configure Ilorin service zones and connect the Stage 2 pricing API to publish fallback zone bands."
        />
      </SurfaceCard>

      <SlideOverDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Add directional zone fare"
        subtitle="Origin Zone → Destination Zone · Whole NGN"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <FormField
            id="zone-origin"
            label="Origin service zone"
            required
            value={originZone}
            onChange={(e) => setOriginZone(e.target.value)}
            placeholder="Origin zone code or name"
          />
          <FormField
            id="zone-dest"
            label="Destination service zone"
            required
            value={destZone}
            onChange={(e) => setDestZone(e.target.value)}
            placeholder="Destination zone code or name"
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FormField
              id="zone-min"
              label="Min (₦)"
              inputMode="numeric"
              required
              value={minFare}
              onChange={(e) => setMinFare(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="0"
            />
            <FormField
              id="zone-rec"
              label="Recommended (₦)"
              inputMode="numeric"
              required
              value={recFare}
              onChange={(e) => setRecFare(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="0"
            />
            <FormField
              id="zone-max"
              label="Max (₦)"
              inputMode="numeric"
              required
              value={maxFare}
              onChange={(e) => setMaxFare(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="0"
            />
          </div>
          {formError && (
            <NoticeBanner tone="danger" title="Validation error">
              {formError}
            </NoticeBanner>
          )}
          {backendNotice && (
            <NoticeBanner tone="warning" title="Admin pricing API pending">
              {backendNotice}
            </NoticeBanner>
          )}
          <Button type="submit" variant="accent" size="lg" fullWidth>
            Save zone fare
          </Button>
        </form>
      </SlideOverDrawer>
    </div>
  );
}
