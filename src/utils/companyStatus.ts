// ═══════════════════════════════════════════════════════
// FinMatrix Admin — Company status, in the console's words
// ═══════════════════════════════════════════════════════
// The same rules as the admin web's models/platform.ts, so a company reads the
// same, and offers the same actions, in both consoles.

export type CompanyStage = 'pending' | 'active' | 'inactive' | 'rejected';

/** A company that was created but never submitted for review. */
export const isUnsubmitted = (status: string | null | undefined): boolean =>
  status === 'email_verified' || status === 'draft' || status === 'unverified';

/**
 * What a company is waiting on, for deciding what can be done to it. The
 * server stores `approved` for active and accepts `suspended` for inactive; a
 * never-submitted company sits in the approval queue and needs the same
 * decision as a submitted one.
 */
export const companyStage = (status: string | null | undefined): CompanyStage => {
  if (!status || status === 'approved' || status === 'active') return 'active';
  if (status === 'inactive' || status === 'suspended') return 'inactive';
  if (status === 'rejected') return 'rejected';
  return 'pending';
};

/**
 * Badge wording: what an administrator did or is asked to do, not the DB word.
 * Given the row, an inactive company reads "Suspended" when FinMatrix
 * suspended it and "Inactive" when its plan ended.
 */
export const companyStatusLabel = (
  status: string | null | undefined,
  row?: { suspendedAt?: string | null },
): string => {
  if (isUnsubmitted(status)) return 'Not submitted';
  switch (companyStage(status)) {
    case 'active':
      return 'Active';
    case 'inactive':
      if (!row) return 'Deactivated';
      return row.suspendedAt ? 'Suspended' : 'Inactive';
    case 'rejected':
      return 'Rejected';
    default:
      return 'Awaiting approval';
  }
};

// ── Deletion ──
// Deleting happens in the admin console: a real company or person is locked
// at once and deleted after 30 days unless restored there; a tester goes at
// once. Here a deletion only explains itself and takes away Reactivate, which
// the server would refuse while it waits.

type HasStatus = { status: string } | null | undefined;

/** Waiting, running or failed: the account is locked and cannot be reactivated. */
export const deletionHoldsAccount = (d: HasStatus): boolean =>
  !!d && ['scheduled', 'pending', 'backing_up', 'deleting', 'failed'].includes(d.status);

/** Running now: nothing to do but wait. */
export const deletionRunning = (d: HasStatus): boolean =>
  !!d && ['pending', 'backing_up', 'deleting'].includes(d.status);

const longDay = (iso: string | null | undefined): string => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : '—';
};

/** The pill for a deletion: "Deleting 24 Jan 2027", "Being deleted" or "Deletion failed". */
export const deletionLabel = (d: { status: string; purgeAfter: string | null }): string =>
  d.status === 'failed' ? 'Deletion failed' : deletionRunning(d) ? 'Being deleted' : `Deleting ${longDay(d.purgeAfter)}`;

/** The pill's colour key for statusStyle. */
export const deletionTone = (d: { status: string }): string =>
  d.status === 'failed' ? 'failed' : deletionRunning(d) ? 'processing' : 'suspended';
