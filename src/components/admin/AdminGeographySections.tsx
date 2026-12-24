'use client';

import { useState, type FormEvent } from 'react';
import { Compass, MapPin, Plus } from 'lucide-react';
import { BRAND_CONFIG } from '@/config/brand';
import { PilotMapShell } from '@/components/map/PilotMapShell';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { FilterToolbar } from '@/components/ui/FilterToolbar';
import { FormField } from '@/components/ui/FormField';
import { KpiMetricCard } from '@/components/ui/KpiMetricCard';
import { NoticeBanner } from '@/components/ui/NoticeBanner';
import { SlideOverDrawer } from '@/components/ui/SlideOverDrawer';
import { StatusTag } from '@/components/ui/StatusTag';
import { SurfaceCard } from '@/components/ui/SurfaceCard';
import type { AdminLandmarkRow, AdminZoneRow } from '@/components/admin/types';

interface AdminLandmarksSectionProps {
  landmarksCount: number;
  zonesCount: number;
  landmarks: AdminLandmarkRow[];
}

/**
 * A05 — Landmarks Management.
 */
export function AdminLandmarksSection({
  landmarksCount,
  zonesCount,
  landmarks,
}: AdminLandmarksSectionProps) {
  const [search, setSearch] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [deactivateTarget, setDeactivateTarget] = useState<AdminLandmarkRow | null>(null);
  const [landmarkName, setLandmarkName] = useState('');
  const [landmarkType, setLandmarkType] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [mutationNotice, setMutationNotice] = useState<string | null>(null);

  const filtered = landmarks.filter((item) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.zoneName.toLowerCase().includes(q) ||
      item.landmarkType.toLowerCase().includes(q)
    );
  });

  function handleSaveLandmark(e: FormEvent) {
    e.preventDefault();
    setMutationNotice(
      'Creating or editing verified landmarks requires the Stage 2 admin landmarks CRUD endpoint. No database row was written.'
    );
  }

  const columns: DataTableColumn<AdminLandmarkRow>[] = [
    {
      key: 'name',
      header: 'Landmark',
      render: (row) => (
        <div>
          <p className="font-semibold text-ink">{row.name}</p>
          <p className="text-xs text-ink-muted">{row.landmarkType}</p>
        </div>
      ),
    },
    {
      key: 'zone',
      header: 'Service Zone',
      render: (row) => <span className="text-sm text-ink">{row.zoneName}</span>,
    },
    {
      key: 'coords',
      header: 'Coordinates',
      render: (row) => (
        <span className="font-mono text-xs text-ink-muted tabular-nums">
          {row.latitude.toFixed(4)}, {row.longitude.toFixed(4)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <StatusTag tone={row.isActive && row.isVerified ? 'success' : 'warning'}>
          {row.isActive && row.isVerified ? 'Verified active' : 'Inactive'}
        </StatusTag>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
            Pilot Geography
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink">
            Landmarks Management
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Only administrator-verified {BRAND_CONFIG.pilotArea.city} landmarks with real coordinates appear to customers.
          </p>
        </div>
        <Button
          variant="accent"
          onClick={() => {
            setMutationNotice(null);
            setDrawerOpen(true);
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Add landmark</span>
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <KpiMetricCard
          label="Verified Landmarks"
          value={landmarksCount}
          detail="Live DB count"
          icon={<MapPin className="h-4 w-4 text-status-success" aria-hidden="true" />}
          tone="success"
        />
        <KpiMetricCard
          label="Active Service Zones"
          value={zonesCount}
          detail="Live DB count"
          icon={<Compass className="h-4 w-4 text-brand-navy" aria-hidden="true" />}
        />
        <KpiMetricCard
          label="Pending Verification"
          value={landmarks.filter((l) => !l.isVerified).length}
          tone="warning"
        />
        <KpiMetricCard
          label="Inactive Landmarks"
          value={landmarks.filter((l) => !l.isActive).length}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-start">
        <div className="xl:col-span-8">
          <SurfaceCard padded={false}>
            <div className="border-b border-hairline p-4 sm:p-5">
              <FilterToolbar
                searchValue={search}
                onSearchChange={setSearch}
                searchPlaceholder="Search landmarks or zones..."
              />
            </div>
            <DataTable
              columns={columns}
              rows={filtered}
              rowKey={(row) => row.id}
              onRowClick={(row) => setDeactivateTarget(row)}
              emptyTitle="No verified landmarks configured yet"
              emptyDescription="Zero fabricated Ilorin landmarks are seeded. Connect the Stage 2 admin geography API to create and verify real landmarks."
            />
          </SurfaceCard>
        </div>

        <div className="xl:col-span-4">
          <SurfaceCard
            kicker="Zone Preview"
            title={`${BRAND_CONFIG.pilotArea.city} Reference Viewport`}
          >
            <PilotMapShell
              heightClass="h-72"
              caption="Verified landmark coordinates will plot here once configured."
            />
          </SurfaceCard>
        </div>
      </div>

      <SlideOverDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Add verified landmark"
        subtitle="Requires real verified latitude/longitude within an active Ilorin service zone"
      >
        <form onSubmit={handleSaveLandmark} className="space-y-4">
          <FormField
            id="admin-landmark-name"
            label="Landmark name"
            required
            value={landmarkName}
            onChange={(e) => setLandmarkName(e.target.value)}
            placeholder="Verified official landmark name"
          />
          <FormField
            id="admin-landmark-type"
            label="Landmark type"
            required
            value={landmarkType}
            onChange={(e) => setLandmarkType(e.target.value)}
            placeholder="e.g. Junction, Campus Gate, Market, Hospital"
          />
          <div className="grid grid-cols-2 gap-3">
            <FormField
              id="admin-landmark-lat"
              label="Latitude"
              required
              value={latitude}
              onChange={(e) => setLatitude(e.target.value)}
              placeholder="8.4966"
            />
            <FormField
              id="admin-landmark-lng"
              label="Longitude"
              required
              value={longitude}
              onChange={(e) => setLongitude(e.target.value)}
              placeholder="4.5421"
            />
          </div>
          {mutationNotice && (
            <NoticeBanner tone="warning" title="Admin geography API pending">
              {mutationNotice}
            </NoticeBanner>
          )}
          <Button type="submit" variant="accent" size="lg" fullWidth>
            Save landmark
          </Button>
        </form>
      </SlideOverDrawer>

      <ConfirmDialog
        open={Boolean(deactivateTarget)}
        onClose={() => setDeactivateTarget(null)}
        onConfirm={() => {
          setDeactivateTarget(null);
          setMutationNotice(
            'Deactivating landmarks requires the Stage 2 admin geography API.'
          );
        }}
        title="Deactivate landmark?"
        description="Deactivated landmarks remain in historical ride records but are hidden from new customer requests."
        confirmLabel="Deactivate landmark"
        confirmVariant="danger"
      />
    </div>
  );
}

interface AdminZonesSectionProps {
  zonesCount: number;
  zones: AdminZoneRow[];
}

/**
 * A06 — Service Zones Management.
 */
export function AdminZonesSection({ zonesCount, zones }: AdminZonesSectionProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [zoneCode, setZoneCode] = useState('');
  const [zoneName, setZoneName] = useState('');
  const [zoneDesc, setZoneDesc] = useState('');
  const [mutationNotice, setMutationNotice] = useState<string | null>(null);

  function handleSaveZone(e: FormEvent) {
    e.preventDefault();
    setMutationNotice(
      'Creating or editing service zones requires the Stage 2 admin zones CRUD API. No database row was written.'
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
            Pilot Coverage
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink">
            Service Zones Management
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Define operational zones within the {BRAND_CONFIG.pilotArea.city} pilot boundary ({zonesCount} configured).
          </p>
        </div>
        <Button
          variant="accent"
          onClick={() => {
            setMutationNotice(null);
            setDrawerOpen(true);
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Create service zone</span>
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-start">
        <div className="xl:col-span-7">
          <SurfaceCard
            kicker="Configured Zones"
            title={`Active Ilorin Service Zones (${zonesCount})`}
          >
            {zones.length === 0 ? (
              <NoticeBanner tone="info" title="No service zones created yet">
                Zero placeholder service zones are pre-seeded. Once real Ilorin zone polygons and codes are created via the Stage 2 admin API, they will appear here with linked landmark counts.
              </NoticeBanner>
            ) : (
              <div className="divide-y divide-hairline">
                {zones.map((zone) => (
                  <div
                    key={zone.id}
                    className="flex items-start justify-between gap-4 py-3.5 first:pt-0 last:pb-0"
                  >
                    <div>
                      <p className="font-semibold text-ink">
                        {zone.name}{' '}
                        <span className="font-mono text-xs text-ink-muted">
                          ({zone.code})
                        </span>
                      </p>
                      {zone.description && (
                        <p className="mt-0.5 text-xs text-ink-muted">
                          {zone.description}
                        </p>
                      )}
                      <p className="mt-1 text-xs text-ink-muted tabular-nums">
                        {zone.linkedLandmarksCount} linked landmarks
                      </p>
                    </div>
                    <StatusTag tone={zone.isActive ? 'success' : 'neutral'}>
                      {zone.isActive ? 'Active' : 'Inactive'}
                    </StatusTag>
                  </div>
                ))}
              </div>
            )}
          </SurfaceCard>
        </div>

        <div className="xl:col-span-5">
          <SurfaceCard kicker="Boundary Context" title="Pilot Service Area">
            <PilotMapShell
              heightClass="h-72"
              caption="Zone boundary GeoJSON polygons render here once configured in PostgreSQL."
            />
          </SurfaceCard>
        </div>
      </div>

      <SlideOverDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Create service zone"
        subtitle="Pilot area code defaults to ILORIN"
      >
        <form onSubmit={handleSaveZone} className="space-y-4">
          <FormField
            id="admin-zone-code"
            label="Zone code"
            required
            value={zoneCode}
            onChange={(e) => setZoneCode(e.target.value)}
            placeholder="e.g. ILR-Z1"
          />
          <FormField
            id="admin-zone-name"
            label="Zone name"
            required
            value={zoneName}
            onChange={(e) => setZoneName(e.target.value)}
            placeholder="Verified Ilorin zone name"
          />
          <FormField
            id="admin-zone-desc"
            label="Coverage notes"
            value={zoneDesc}
            onChange={(e) => setZoneDesc(e.target.value)}
            placeholder="Optional boundary notes"
          />
          {mutationNotice && (
            <NoticeBanner tone="warning" title="Admin zones API pending">
              {mutationNotice}
            </NoticeBanner>
          )}
          <Button type="submit" variant="accent" size="lg" fullWidth>
            Create zone
          </Button>
        </form>
      </SlideOverDrawer>
    </div>
  );
}
