// ═══════════════════════════════════════════════════════
// FinMatrix Admin (app) — what we know about an account
// ═══════════════════════════════════════════════════════
// Real business, tester (from the testing phase; may be bulk-deleted in the
// console), or not reviewed yet. The server derives it from is_demo and
// customer_verified_at and is its only writer; this file only words and
// colours it. Mirrors the admin web console's models/companyLabel.ts.

export type CompanyLabel = 'real' | 'tester' | 'unreviewed';

export const COMPANY_LABELS: readonly CompanyLabel[] = ['real', 'unreviewed', 'tester'];

export const COMPANY_LABEL_TEXT: Record<CompanyLabel, string> = {
  real: 'Real business',
  tester: 'Tester',
  unreviewed: 'Not reviewed',
};

/** The status tier each label reads as: green, calm blue, grey. */
export const COMPANY_LABEL_STATUS: Record<CompanyLabel, string> = {
  real: 'active',
  unreviewed: 'open',
  tester: 'draft',
};

export const isCompanyLabel = (v: unknown): v is CompanyLabel =>
  typeof v === 'string' && (COMPANY_LABELS as readonly string[]).includes(v);

/**
 * A row's label. Rows from a server that predates labels carry only isDemo:
 * a demo is a tester, anything else is not reviewed.
 */
export const labelOf = (row: { accountLabel?: string | null; isDemo?: boolean | null }): CompanyLabel =>
  isCompanyLabel(row.accountLabel) ? row.accountLabel : row.isDemo ? 'tester' : 'unreviewed';

/** What a bulk "mark as" says before it runs. */
export function labelConfirmText(label: CompanyLabel, count: number): { title: string; message: string } {
  const n = `${count} ${count === 1 ? 'company' : 'companies'}`;
  switch (label) {
    case 'real':
      return {
        title: `Mark ${n} as real ${count === 1 ? 'business' : 'businesses'}?`,
        message: 'They show under Real businesses and in Applications. Real businesses can never be deleted in bulk.',
      };
    case 'tester':
      return {
        title: `Mark ${n} as ${count === 1 ? 'a tester' : 'testers'}?`,
        message: 'Testers are left out of Applications and the counts, and can be deleted in bulk from the console. Nothing is deleted now.',
      };
    default:
      return { title: `Clear the label on ${n}?`, message: 'They go back to Not reviewed.' };
  }
}

/**
 * The plan an application asked for, as the team reads it. The customer's
 * wording for "unsure" ("Not sure — FinMatrix will contact me") reads oddly
 * in a console.
 */
export function planAsked(plan: string | null | undefined, label: string | null | undefined): string | null {
  if (plan === 'unsure' || (!plan && label?.startsWith('Not sure'))) return 'Not sure yet';
  return label ?? plan ?? null;
}

/** Server reasons are written to sit mid-sentence in emails; on their own they start with a capital. */
export const asSentence = (s: string | null | undefined): string | null =>
  s ? s.charAt(0).toUpperCase() + s.slice(1) : null;

/** When a trial in its review window starts: "in 12 min", "in under a minute", "any moment now". */
export function startsIn(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '';
  const minutes = Math.ceil((new Date(iso).getTime() - now) / 60_000);
  if (minutes <= 0) return 'any moment now';
  if (minutes === 1) return 'in under a minute';
  return `in ${minutes} min`;
}
