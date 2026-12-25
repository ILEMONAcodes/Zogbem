'use client';

import { useState } from 'react';
import { ShieldCheck, UserCheck } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { FilterToolbar } from '@/components/ui/FilterToolbar';
import { KpiMetricCard } from '@/components/ui/KpiMetricCard';
import { NoticeBanner } from '@/components/ui/NoticeBanner';
import { SegmentedToggle } from '@/components/ui/SegmentedToggle';
import { SlideOverDrawer } from '@/components/ui/SlideOverDrawer';
import { StatusTag } from '@/components/ui/StatusTag';
import { SurfaceCard } from '@/components/ui/SurfaceCard';
import type { AdminApplicationRow, AdminRiderRow } from '@/components/admin/types';

interface AdminRiderManagementProps {
  totalRidersCount: number;
  riders: AdminRiderRow[];
}

type RiderFilter = 'all' | 'pending_approval' | 'approved' | 'rejected' | 'suspended';

/**
 * Corrected A03 — Rider Management & Approval (no mandatory invitation column).
 */
export function AdminRiderManagementSection({
  totalRidersCount,
  riders,
}: AdminRiderManagementProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<RiderFilter>('all');
  const [selected, setSelected] = useState<AdminRiderRow | null>(null);
  const [pendingAction, setPendingAction] = useState<'approve' | 'reject' | null>(null);
  const [backendNotice, setBackendNotice] = useState<string | null>(null);

  const filtered = riders.filter((r) => {
    if (filter !== 'all' && r.approvalStatus !== filter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      r.fullName.toLowerCase().includes(q) ||
      (r.plateNumber ?? '').toLowerCase().includes(q)
    );
  });

  const columns: DataTableColumn<AdminRiderRow>[] = [
    {
      key: 'name',
      header: 'Rider',
      render: (row) => (
        <div>
          <p className="font-semibold text-ink">{row.fullName}</p>
          <p className="text-xs text-ink-muted tabular-nums">{row.phoneMasked}</p>
        </div>
      ),
    },
    {
      key: 'bike',
      header: 'Okada',
      render: (row) => (
        <span className="font-mono text-xs text-ink">
          {row.plateNumber ?? 'Pending'}
          {row.bikeModel ? ` · ${row.bikeModel}` : ''}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Approval Status',
      render: (row) => (
        <StatusTag
          tone={
            row.approvalStatus === 'approved'
              ? 'success'
              : row.approvalStatus === 'pending_approval'
                ? 'warning'
                : 'danger'
          }
        >
          {row.approvalStatus.replace('_', ' ')}
        </StatusTag>
      ),
    },
    {
      key: 'availability',
      header: 'Mode',
      render: (row) => (
        <StatusTag tone={row.isOnline ? 'success' : 'neutral'}>
          {row.isOnline ? 'Free' : 'Busy'}
        </StatusTag>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
          Rider Directory
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink">
          Rider Management &amp; Approval
        </h1>
        <p className="mt-1 text-sm text-ink-muted">
          Review registered okada riders, inspect verification eligibility, and control operational approval.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <KpiMetricCard
          label="Total Riders"
          value={totalRidersCount}
          detail="Live DB count"
          icon={<UserCheck className="h-4 w-4 text-brand-navy" aria-hidden="true" />}
        />
        <KpiMetricCard
          label="Awaiting Approval"
          value={riders.filter((r) => r.approvalStatus === 'pending_approval').length}
          tone="warning"
        />
        <KpiMetricCard
          label="Approved"
          value={riders.filter((r) => r.approvalStatus === 'approved').length}
          tone="success"
        />
        <KpiMetricCard
          label="Not Approved / Suspended"
          value={
            riders.filter(
              (r) => r.approvalStatus === 'rejected' || r.approvalStatus === 'suspended'
            ).length
          }
          tone="danger"
        />
      </div>

      <SurfaceCard padded={false}>
        <div className="border-b border-hairline p-4 sm:p-5">
          <FilterToolbar
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search by rider name or plate..."
            filters={
              <SegmentedToggle<RiderFilter>
                ariaLabel="Filter riders by approval status"
                size="sm"
                value={filter}
                onChange={setFilter}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'pending_approval', label: 'Awaiting' },
                  { value: 'approved', label: 'Approved' },
                  { value: 'rejected', label: 'Not approved' },
                ]}
              />
            }
          />
        </div>

        <DataTable
          columns={columns}
          rows={filtered}
          rowKey={(row) => row.profileId}
          onRowClick={(row) => {
            setSelected(row);
            setBackendNotice(null);
          }}
          emptyTitle="No rider records loaded"
          emptyDescription="Live rider directory queries and approve/reject mutations will connect here once the admin rider management API is wired to Migration 0011."
        />
      </SurfaceCard>

      <SlideOverDrawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.fullName ?? 'Rider Review'}
        subtitle="Operational approval review · No invitation code required"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="outline-danger"
              onClick={() => setPendingAction('reject')}
            >
              Reject / Suspend
            </Button>
            <Button
              variant="success"
              onClick={() => setPendingAction('approve')}
            >
              Approve rider
            </Button>
          </div>
        }
      >
        {selected && (
          <div className="space-y-4">
            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between gap-4 border-b border-hairline pb-2.5">
                <dt className="text-ink-muted">Approval status</dt>
                <dd className="font-semibold text-ink">
                  {selected.approvalStatus.replace('_', ' ')}
                </dd>
              </div>
              <div className="flex justify-between gap-4 border-b border-hairline pb-2.5">
                <dt className="text-ink-muted">Masked contact</dt>
                <dd className="tabular-nums">{selected.phoneMasked}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-ink-muted">Okada plate</dt>
                <dd className="font-mono">{selected.plateNumber ?? 'Pending'}</dd>
              </div>
            </dl>
            {backendNotice && (
              <NoticeBanner tone="warning" title="Admin approval API pending">
                {backendNotice}
              </NoticeBanner>
            )}
          </div>
        )}
      </SlideOverDrawer>

      <ConfirmDialog
        open={Boolean(pendingAction)}
        onClose={() => setPendingAction(null)}
        onConfirm={() => {
          setPendingAction(null);
          setBackendNotice(
            'Persisting rider approval decisions with immutable audit logging will activate once the admin rider review endpoint is connected.'
          );
        }}
        title={
          pendingAction === 'approve'
            ? 'Approve this okada rider?'
            : 'Reject or suspend this rider?'
        }
        description="Every administrative approval decision is recorded in the append-only admin_audit_logs table."
        confirmLabel={pendingAction === 'approve' ? 'Confirm approval' : 'Confirm rejection'}
        confirmVariant={pendingAction === 'approve' ? 'success' : 'danger'}
      />
    </div>
  );
}

interface AdminApplicationsSectionProps {
  applications: AdminApplicationRow[];
  legacyInvitationsCount: number;
}

type ApplicationStageFilter =
  | 'all'
  | 'contact_pending'
  | 'eligibility_review'
  | 'ready_for_approval';

/**
 * Corrected A04 — Rider Applications & Verification (replaces legacy Invitation Management).
 * Separates applicant verification from final operational approval.
 */
export function AdminApplicationsSection({
  applications,
  legacyInvitationsCount,
}: AdminApplicationsSectionProps) {
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<ApplicationStageFilter>('all');
  const [selected, setSelected] = useState<AdminApplicationRow | null>(null);
  const [decisionNotice, setDecisionNotice] = useState<string | null>(null);

  const filtered = applications.filter((a) => {
    if (stageFilter !== 'all' && a.verificationStage !== stageFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      a.applicantName.toLowerCase().includes(q) ||
      a.email.toLowerCase().includes(q) ||
      (a.plateNumber ?? '').toLowerCase().includes(q)
    );
  });

  const columns: DataTableColumn<AdminApplicationRow>[] = [
    {
      key: 'applicant',
      header: 'Applicant',
      render: (row) => (
        <div>
          <p className="font-semibold text-ink">{row.applicantName}</p>
          <p className="text-xs text-ink-muted">{row.email}</p>
        </div>
      ),
    },
    {
      key: 'phone',
      header: 'Contact',
      render: (row) => <span className="tabular-nums text-xs">{row.phoneMasked}</span>,
    },
    {
      key: 'stage',
      header: 'Verification Stage',
      render: (row) => (
        <StatusTag
          tone={
            row.verificationStage === 'ready_for_approval'
              ? 'success'
              : row.verificationStage === 'rejected'
                ? 'danger'
                : 'warning'
          }
        >
          {row.verificationStage.replace(/_/g, ' ')}
        </StatusTag>
      ),
    },
    {
      key: 'submitted',
      header: 'Submitted',
      align: 'right',
      render: (row) => (
        <span className="text-xs text-ink-muted tabular-nums">{row.submittedAt}</span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
          Open Rider Registration
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink">
          Rider Applications &amp; Verification
        </h1>
        <p className="mt-1 text-sm text-ink-muted">
          Verify contact details, rider identity, and okada operating eligibility for public applicants before granting operational approval.
        </p>
      </div>

      <NoticeBanner tone="info" title="Admin verification API pending">
        Public rider applications are already live on /rider under Migration 0011. This admin verification queue will load live applicants and enable verify/approve/reject actions once the admin rider review API is connected. Legacy database invitations ({legacyInvitationsCount}) remain preserved untouched in PostgreSQL.
      </NoticeBanner>

      <SurfaceCard padded={false}>
        <div className="border-b border-hairline p-4 sm:p-5">
          <FilterToolbar
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search applicants by name, email, or plate..."
            filters={
              <SegmentedToggle<ApplicationStageFilter>
                ariaLabel="Filter applications by verification stage"
                size="sm"
                value={stageFilter}
                onChange={setStageFilter}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'contact_pending', label: 'Contact' },
                  { value: 'eligibility_review', label: 'Eligibility' },
                  { value: 'ready_for_approval', label: 'Ready' },
                ]}
              />
            }
          />
        </div>

        <DataTable
          columns={columns}
          rows={filtered}
          rowKey={(row) => row.id}
          onRowClick={(row) => {
            setSelected(row);
            setDecisionNotice(null);
          }}
          emptyTitle="No public rider applications in queue"
          emptyDescription="Newly submitted okada rider applications from /rider will queue here for step-by-step verification once the admin rider review API is connected."
        />
      </SurfaceCard>

      <SlideOverDrawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.applicantName ?? 'Application Verification'}
        subtitle="Verification decisions are distinct from operational approval"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="outline-danger"
              onClick={() =>
                setDecisionNotice(
                  'Recording verification rejection will activate once the admin rider review API is connected.'
                )
              }
            >
              Mark ineligible
            </Button>
            <Button
              variant="accent"
              onClick={() =>
                setDecisionNotice(
                  'Marking an application verified will activate once the admin rider review API is connected.'
                )
              }
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>Mark verified</span>
            </Button>
          </div>
        }
      >
        {selected && (
          <div className="space-y-4">
            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between gap-4 border-b border-hairline pb-2.5">
                <dt className="text-ink-muted">Email</dt>
                <dd className="font-medium text-ink">{selected.email}</dd>
              </div>
              <div className="flex justify-between gap-4 border-b border-hairline pb-2.5">
                <dt className="text-ink-muted">Phone</dt>
                <dd className="tabular-nums">{selected.phoneMasked}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-ink-muted">Plate number</dt>
                <dd className="font-mono">{selected.plateNumber ?? 'Not supplied'}</dd>
              </div>
            </dl>
            {decisionNotice && (
              <NoticeBanner tone="warning" title="Verification API pending">
                {decisionNotice}
              </NoticeBanner>
            )}
          </div>
        )}
      </SlideOverDrawer>
    </div>
  );
}
