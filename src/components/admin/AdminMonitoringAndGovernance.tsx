'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Download,
  Lock,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { BRAND_CONFIG } from '@/config/brand';
import { Button } from '@/components/ui/Button';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { FilterToolbar } from '@/components/ui/FilterToolbar';
import { KpiMetricCard } from '@/components/ui/KpiMetricCard';
import { NoticeBanner } from '@/components/ui/NoticeBanner';
import { SlideOverDrawer } from '@/components/ui/SlideOverDrawer';
import { StatusTag } from '@/components/ui/StatusTag';
import { SurfaceCard } from '@/components/ui/SurfaceCard';
import { TimelineStepper } from '@/components/ui/TimelineStepper';
import {
  formatAdminDateTime,
  formatAdminNaira,
  type AdminAuditRow,
  type AdminRideRow,
  type AdminSectionId,
} from '@/components/admin/types';

interface AdminRideMonitoringSectionProps {
  rides: AdminRideRow[];
  onRefresh: () => void;
}

/**
 * A09 — Ride Monitoring with privacy-masked details drawer & vertical lifecycle timeline.
 */
export function AdminRideMonitoringSection({
  rides,
  onRefresh,
}: AdminRideMonitoringSectionProps) {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<AdminRideRow | null>(null);

  const filtered = rides.filter((row) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      row.referenceCode.toLowerCase().includes(q) ||
      row.pickupAreaLabel.toLowerCase().includes(q) ||
      row.destinationLabel.toLowerCase().includes(q)
    );
  });

  const columns: DataTableColumn<AdminRideRow>[] = [
    {
      key: 'ref',
      header: 'Ride Ref',
      render: (row) => (
        <span className="font-mono text-xs font-semibold text-brand-navy tabular-nums">
          {row.referenceCode}
        </span>
      ),
    },
    {
      key: 'journey',
      header: 'Route',
      render: (row) => (
        <div>
          <p className="font-medium text-ink">
            {row.pickupAreaLabel} → {row.destinationLabel}
          </p>
          <p className="text-xs text-ink-muted">{row.customerMaskedContact}</p>
        </div>
      ),
    },
    {
      key: 'rider',
      header: 'Matched Rider',
      render: (row) => <span className="text-sm">{row.riderName ?? 'Unmatched'}</span>,
    },
    {
      key: 'fare',
      header: 'Fare',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-ink tabular-nums">
          {row.agreedFareNgn !== null
            ? formatAdminNaira(row.agreedFareNgn)
            : formatAdminNaira(row.proposedFareNgn)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <StatusTag
          tone={
            row.status === 'completed'
              ? 'success'
              : row.status === 'cancelled' || row.status === 'expired'
                ? 'danger'
                : 'navy'
          }
        >
          {row.status.replace('_', ' ')}
        </StatusTag>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
            Live Operations
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink">
            Ride Monitoring
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Read-only operational visibility across okada ride requests, fare negotiations, and trip states.
          </p>
        </div>
        <Button variant="secondary" onClick={onRefresh}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          <span>Refresh list</span>
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <KpiMetricCard
          label="Open Requests"
          value={rides.filter((r) => r.status === 'open').length}
        />
        <KpiMetricCard
          label="Negotiating"
          value={rides.filter((r) => r.status === 'negotiating').length}
          tone="warning"
        />
        <KpiMetricCard
          label="In Progress"
          value={
            rides.filter(
              (r) => r.status === 'rider_en_route' || r.status === 'in_progress'
            ).length
          }
        />
        <KpiMetricCard
          label="Completed"
          value={rides.filter((r) => r.status === 'completed').length}
          tone="success"
        />
      </div>

      <SurfaceCard padded={false}>
        <div className="border-b border-hairline p-4 sm:p-5">
          <FilterToolbar
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search by reference, pickup area, or destination..."
          />
        </div>
        <DataTable
          columns={columns}
          rows={filtered}
          rowKey={(row) => row.id}
          onRowClick={(row) => setSelected(row)}
          emptyTitle="No ride requests to monitor yet"
          emptyDescription="Live ride monitoring rows will populate automatically once Stage 2/3 ride request creation and dispatch are active."
        />
      </SurfaceCard>

      <SlideOverDrawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? `Ride ${selected.referenceCode}` : 'Ride Details'}
        subtitle="Customer contact masked · Offline cash settlement"
      >
        {selected && (
          <div className="space-y-5">
            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between gap-4 border-b border-hairline pb-2.5">
                <dt className="text-ink-muted">Pickup area</dt>
                <dd className="text-right font-medium text-ink">
                  {selected.pickupAreaLabel}
                </dd>
              </div>
              <div className="flex justify-between gap-4 border-b border-hairline pb-2.5">
                <dt className="text-ink-muted">Destination</dt>
                <dd className="text-right font-medium text-ink">
                  {selected.destinationLabel}
                </dd>
              </div>
              <div className="flex justify-between gap-4 border-b border-hairline pb-2.5">
                <dt className="text-ink-muted">Customer contact</dt>
                <dd className="font-mono text-xs">{selected.customerMaskedContact}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-ink-muted">Agreed / Proposed fare</dt>
                <dd className="font-bold text-brand-navy tabular-nums">
                  {selected.agreedFareNgn !== null
                    ? formatAdminNaira(selected.agreedFareNgn)
                    : formatAdminNaira(selected.proposedFareNgn)}
                </dd>
              </div>
            </dl>

            <div className="border-t border-hairline pt-4">
              <p className="mb-3 text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
                Lifecycle Timeline
              </p>
              <TimelineStepper
                steps={[
                  {
                    id: 'created',
                    label: 'Request created',
                    timestamp: selected.createdAt,
                    state: 'complete',
                  },
                  {
                    id: 'agreed',
                    label: 'Mutual fare agreement',
                    state: selected.agreedFareNgn !== null ? 'complete' : 'current',
                  },
                  {
                    id: 'trip',
                    label: 'Trip execution',
                    state:
                      selected.status === 'completed'
                        ? 'complete'
                        : selected.status === 'in_progress'
                          ? 'current'
                          : 'upcoming',
                  },
                ]}
              />
            </div>

            <NoticeBanner tone="info" title="Offline cash settlement">
              ZOGBEM does not process or verify customer-to-rider payments.
            </NoticeBanner>
          </div>
        )}
      </SlideOverDrawer>
    </div>
  );
}

interface AdminSettingsSectionProps {
  onNavigate: (section: AdminSectionId) => void;
}

/**
 * A10 — Application Settings (read-only Phase 1 product identity & fixed invariants).
 */
export function AdminSettingsSection({ onNavigate }: AdminSettingsSectionProps) {
  const invariants = [
    { label: 'Transport Mode', value: 'Okada (motorcycle) only — DB CHECK enforced' },
    { label: 'Pilot Service Area', value: `${BRAND_CONFIG.pilotArea.city} (${BRAND_CONFIG.pilotArea.code})` },
    { label: 'Fare Negotiation Rule', value: 'Mutual agreement required · Maximum 1× counteroffer' },
    { label: 'Settlement Model', value: 'Offline cash settlement only · Zero wallets or commissions' },
    { label: 'Rider Access Control', value: 'Open registration live · Mandatory verification & admin approval' },
    { label: 'Audit Trail Policy', value: 'Append-only PostgreSQL admin_audit_logs (UPDATE/DELETE blocked)' },
  ];

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
          Governance &amp; Configuration
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink">
          Application Settings
        </h1>
        <p className="mt-1 text-sm text-ink-muted">
          Core ZOGBEM Phase 1 operational invariants and links to pilot area configuration.
        </p>
      </div>

      <SurfaceCard
        kicker="Fixed Operational Rules"
        title="Enforced product & security invariants"
        description="These constraints are enforced across both application guards and PostgreSQL Row Level Security."
      >
        <dl className="divide-y divide-hairline text-sm">
          {invariants.map((item) => (
            <div
              key={item.label}
              className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:justify-between sm:gap-4"
            >
              <dt className="font-medium text-ink-muted">{item.label}</dt>
              <dd className="font-semibold text-ink sm:text-right">{item.value}</dd>
            </div>
          ))}
        </dl>
      </SurfaceCard>

      <SurfaceCard
        kicker="Pilot Area & Fare Links"
        title="Operational configuration sections"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {(
            [
              ['landmarks', 'Manage Verified Landmarks (A05)'],
              ['zones', 'Manage Service Zones (A06)'],
              ['route-fares', 'Configure Directional Route Fares (A07)'],
              ['zone-fares', 'Configure Zone-Based Fares (A08)'],
            ] as [AdminSectionId, string][]
          ).map(([id, label]) => (
            <Button
              key={id}
              variant="secondary"
              fullWidth
              onClick={() => onNavigate(id)}
              className="justify-between"
            >
              <span>{label}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          ))}
        </div>
      </SurfaceCard>
    </div>
  );
}

function formatAuditTimestamp(iso: string): string {
  return formatAdminDateTime(iso);
}

interface AdminAuditActivitySectionProps {
  auditCount: number;
  entries: AdminAuditRow[];
}

/**
 * A11 — Audit Activity (live immutable history from GET /api/admin/audit-logs, diff drawer, CSV export).
 */
export function AdminAuditActivitySection({
  auditCount,
  entries: initialEntries,
}: AdminAuditActivitySectionProps) {
  const [entries, setEntries] = useState<AdminAuditRow[]>(initialEntries);
  const [totalCount, setTotalCount] = useState<number>(auditCount);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<AdminAuditRow | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  useEffect(() => {
    setEntries(initialEntries);
    setTotalCount(auditCount);
  }, [initialEntries, auditCount]);

  const fetchAuditLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/audit-logs?limit=100', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      const text = await res.text();
      let payload:
        | { entries?: AdminAuditRow[]; totalCount?: number; error?: string }
        | null = null;
      if (text) {
        try {
          payload = JSON.parse(text) as {
            entries?: AdminAuditRow[];
            totalCount?: number;
            error?: string;
          };
        } catch {
          payload = null;
        }
      }
      if (!res.ok || !payload || !Array.isArray(payload.entries)) {
        setError(
          payload?.error || `Unable to load audit activity (HTTP ${res.status}).`
        );
        return;
      }
      setEntries(payload.entries);
      setTotalCount(
        typeof payload.totalCount === 'number'
          ? payload.totalCount
          : payload.entries.length
      );
    } catch {
      setError('Network error while loading administrative audit activity.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchAuditLogs();
  }, [fetchAuditLogs]);

  const filtered = entries.filter((entry) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      entry.action.toLowerCase().includes(q) ||
      entry.targetTable.toLowerCase().includes(q) ||
      entry.adminLabel.toLowerCase().includes(q) ||
      (entry.reason ?? '').toLowerCase().includes(q) ||
      (entry.targetId ?? '').toLowerCase().includes(q)
    );
  });

  function handleExportCsv() {
    if (filtered.length === 0) {
      setExportNotice('No audit log records are loaded to export yet.');
      return;
    }
    setExportNotice(null);
    const header = [
      'id',
      'action',
      'target_table',
      'target_id',
      'admin',
      'reason',
      'created_at',
    ];
    const lines = [
      header.join(','),
      ...filtered.map((row) =>
        [
          row.id,
          row.action,
          row.targetTable,
          row.targetId ?? '',
          row.adminLabel,
          row.reason ?? '',
          row.createdAt,
        ]
          .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'zogbem-audit-activity.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const columns: DataTableColumn<AdminAuditRow>[] = [
    {
      key: 'action',
      header: 'Action',
      render: (row) => (
        <div>
          <p className="font-semibold text-ink">{row.action}</p>
          <p className="text-xs text-ink-muted">{row.adminLabel}</p>
        </div>
      ),
    },
    {
      key: 'table',
      header: 'Target Table',
      render: (row) => (
        <span className="font-mono text-xs text-brand-navy">{row.targetTable}</span>
      ),
    },
    {
      key: 'reason',
      header: 'Reason',
      render: (row) => (
        <span className="text-xs text-ink-muted">{row.reason ?? '—'}</span>
      ),
    },
    {
      key: 'created',
      header: 'Timestamp',
      align: 'right',
      render: (row) => (
        <span className="text-xs text-ink-muted tabular-nums">
          {formatAuditTimestamp(row.createdAt)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
            Immutable Governance Trail ({totalCount} total)
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink">
            Audit Activity
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Inspect privileged administrative mutations and before/after state snapshots.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => void fetchAuditLogs()}
            disabled={loading}
          >
            <RefreshCw
              className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
          </Button>
          <Button variant="secondary" onClick={handleExportCsv}>
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>Export view</span>
          </Button>
        </div>
      </div>

      <NoticeBanner tone="info" title="Immutable append-only history">
        <span className="inline-flex items-center gap-1.5">
          <Lock className="h-3.5 w-3.5 shrink-0 text-brand-navy" aria-hidden="true" />
          PostgreSQL triggers and RLS prohibit UPDATE and DELETE on <code className="font-mono text-xs">admin_audit_logs</code> for all roles.
        </span>
      </NoticeBanner>

      {error && (
        <NoticeBanner tone="danger" title="Could not load audit activity">
          {error}
        </NoticeBanner>
      )}

      {exportNotice && (
        <NoticeBanner tone="warning" title="Nothing to export">
          {exportNotice}
        </NoticeBanner>
      )}

      <SurfaceCard padded={false}>
        <div className="border-b border-hairline p-4 sm:p-5">
          <FilterToolbar
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search action, table, reason, or administrator..."
          />
        </div>
        <DataTable
          columns={columns}
          rows={filtered}
          rowKey={(row) => row.id}
          onRowClick={(row) => setSelected(row)}
          emptyTitle={loading ? 'Loading audit activity...' : 'No audit activity records found'}
          emptyDescription={
            search.trim()
              ? 'No audit entries match your current search filter.'
              : 'Privileged admin actions such as rider verifications, approvals, rejections, or zone updates will appear here automatically.'
          }
        />
      </SurfaceCard>

      <SlideOverDrawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title="Activity Record"
        subtitle={selected ? `${selected.action} · ${selected.targetTable}` : undefined}
      >
        {selected && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-xs text-status-success font-semibold">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>Immutable audit snapshot</span>
            </div>
            <dl className="space-y-2 rounded-xl border border-hairline bg-canvas/50 p-3.5 text-xs">
              <div className="flex justify-between gap-4">
                <dt className="text-ink-muted">Administrator</dt>
                <dd className="font-semibold text-ink">{selected.adminLabel}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-ink-muted">Timestamp</dt>
                <dd className="font-mono text-ink tabular-nums">
                  {formatAuditTimestamp(selected.createdAt)}
                </dd>
              </div>
              {selected.targetId && (
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-muted">Target ID</dt>
                  <dd className="font-mono text-ink break-all text-right">
                    {selected.targetId}
                  </dd>
                </div>
              )}
              {selected.reason && (
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-muted">Reason</dt>
                  <dd className="text-ink text-right">{selected.reason}</dd>
                </div>
              )}
            </dl>
            <div className="grid grid-cols-1 gap-3">
              <div className="rounded-xl border border-hairline bg-canvas/60 p-3.5">
                <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
                  Previous state
                </p>
                <pre className="mt-2 overflow-x-auto font-mono text-xs text-ink">
                  {JSON.stringify(selected.beforeState ?? {}, null, 2)}
                </pre>
              </div>
              <div className="rounded-xl border border-status-success-border bg-status-success-soft/60 p-3.5">
                <p className="text-[11px] font-semibold tracking-wider text-status-success uppercase">
                  Updated state
                </p>
                <pre className="mt-2 overflow-x-auto font-mono text-xs text-ink">
                  {JSON.stringify(selected.afterState ?? {}, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        )}
      </SlideOverDrawer>
    </div>
  );
}
