'use client';

import { Clock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { NoticeBanner } from '@/components/ui/NoticeBanner';
import { StatusTag } from '@/components/ui/StatusTag';
import { SurfaceCard } from '@/components/ui/SurfaceCard';
import { TimelineStepper, type TimelineStepItem } from '@/components/ui/TimelineStepper';
import type { RiderApprovalStatus } from '@/types/database';

interface RiderApplicationStatusProps {
  fullName: string | null;
  approvalStatus: RiderApprovalStatus | null;
  plateNumber: string | null;
  busy: boolean;
  onSignOut: () => void;
}

/**
 * Corrected R03 — Rider Application Status.
 * Strictly prohibits operational Free/Busy, GPS, or ride-request controls while unapproved.
 */
export function RiderApplicationStatus({
  fullName,
  approvalStatus,
  plateNumber,
  busy,
  onSignOut,
}: RiderApplicationStatusProps) {
  const isPending = !approvalStatus || approvalStatus === 'pending_approval';
  const isRejected = approvalStatus === 'rejected';
  const isSuspended = approvalStatus === 'suspended';

  const steps: TimelineStepItem[] = [
    {
      id: 'submitted',
      label: 'Application submitted',
      description: 'Your rider account record is registered in ZOGBEM.',
      state: 'complete',
    },
    {
      id: 'contact',
      label: 'Contact & identity verification',
      description: 'Verification of phone, email, and rider identity details.',
      state: isPending ? 'current' : isRejected ? 'blocked' : 'complete',
    },
    {
      id: 'eligibility',
      label: 'Okada & operating eligibility review',
      description: 'Motorcycle, plate, and Ilorin pilot operating checks.',
      state: isPending ? 'upcoming' : isRejected ? 'blocked' : 'complete',
    },
    {
      id: 'approval',
      label: 'Administrator approval decision',
      description: isSuspended
        ? 'Operational access is currently suspended by an administrator.'
        : isRejected
          ? 'Application was not approved for operational access.'
          : 'An active administrator must approve your account before marketplace access unlocks.',
      state: isPending ? 'upcoming' : 'blocked',
    },
  ];

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <section
        className={`rounded-2xl border p-6 ${
          isPending
            ? 'border-status-warning-border bg-status-warning-soft'
            : 'border-status-danger-border bg-status-danger-soft'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {isPending ? (
              <Clock className="h-5 w-5 text-status-warning" aria-hidden="true" />
            ) : (
              <ShieldAlert className="h-5 w-5 text-status-danger" aria-hidden="true" />
            )}
            <StatusTag tone={isPending ? 'warning' : 'danger'}>
              {isPending
                ? 'Pending approval'
                : isSuspended
                  ? 'Account suspended'
                  : 'Application not approved'}
            </StatusTag>
          </div>
          <span className="text-xs font-medium text-ink-muted">Okada Rider</span>
        </div>

        <h1 className="mt-3 text-2xl font-bold tracking-tight text-ink">
          {isPending
            ? "We're reviewing your application."
            : isSuspended
              ? 'Your rider access is suspended.'
              : 'Your application was not approved.'}
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
          {isPending
            ? 'Registration does not grant operational access. Once verification is complete and an active administrator approves your account, your rider dashboard will unlock automatically.'
            : 'Operational marketplace tools remain locked until an active administrator restores or approves your rider profile.'}
        </p>
      </section>

      <SurfaceCard
        kicker="Verification Progress"
        title="Approval checklist"
        description="Operational controls (Free/Busy mode and ride requests) remain disabled until all steps pass."
      >
        <TimelineStepper steps={steps} orientation="vertical" />
      </SurfaceCard>

      <SurfaceCard kicker="Application Summary" title="Registered rider details">
        <dl className="space-y-2.5 text-sm">
          <div className="flex justify-between gap-4 border-b border-hairline pb-2.5">
            <dt className="text-ink-muted">Applicant name</dt>
            <dd className="font-medium text-ink">{fullName ?? 'Rider'}</dd>
          </div>
          <div className="flex justify-between gap-4 border-b border-hairline pb-2.5">
            <dt className="text-ink-muted">Vehicle category</dt>
            <dd className="font-medium text-ink">Okada (motorcycle only)</dd>
          </div>
          <div className="flex justify-between gap-4 border-b border-hairline pb-2.5">
            <dt className="text-ink-muted">Plate number</dt>
            <dd className="font-mono text-ink">{plateNumber ?? 'Pending verification'}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-ink-muted">Operational status</dt>
            <dd className="font-semibold text-status-warning">
              Locked until approved
            </dd>
          </div>
        </dl>

        <div className="mt-4">
          <NoticeBanner tone="info" title="Server-enforced approval gate">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-brand-navy" aria-hidden="true" />
              Row Level Security prevents unapproved accounts from reading customer ride requests or sending offers.
            </span>
          </NoticeBanner>
        </div>

        <div className="mt-5 border-t border-hairline pt-4">
          <Button variant="secondary" fullWidth onClick={onSignOut} disabled={busy}>
            Sign out
          </Button>
        </div>
      </SurfaceCard>
    </div>
  );
}
