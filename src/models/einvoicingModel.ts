// ═══════════════════════════════════════════════════════
// FinMatrix Admin — E-invoicing (FBR Digital Invoicing / ZATCA)
// ═══════════════════════════════════════════════════════
// The admin website's models/einvoicing.ts, for the app. One company's
// e-invoicing health: statuses, counts and certificate dates only. No key,
// token, one-time password or secret is in these responses, and nothing here
// should ever ask for one.

export type EinvCountry = 'PK' | 'SA';

export const EINV_COUNTRIES: Record<EinvCountry, { label: string; authority: string; currency: string }> = {
  PK: { label: 'Pakistan', authority: 'FBR', currency: 'PKR' },
  SA: { label: 'Saudi Arabia', authority: 'ZATCA', currency: 'SAR' },
};

/** Statuses that count as a valid e-invoice. */
const VALID = ['cleared', 'cleared_warn', 'reported', 'reported_warn', 'accepted'];
/** On its way: FinMatrix retries these by itself. */
export const WAITING_STATUSES = ['issuing', 'pending', 'paused'];
const NEEDS_FIX = ['rejected', 'invalid', 'not_accepted', 'uncertain'];

export interface EinvDevice {
  id: string;
  name: string;
  status: string;
  certNotAfter: string | null;
}

export interface FbrConnection {
  /** `unavailable`: the e-invoicing service did not answer. */
  status: string;
  configured: boolean;
  environment: string | null;
}

export interface EinvSummary {
  enabled: boolean;
  /** On AND offered by this server and the company's plan. */
  effective: boolean;
  profileConnected: boolean;
  country: EinvCountry | null;
  homeCurrency: string;
  availableCountries: EinvCountry[];
  statuses: Record<string, number>;
  waiting: { count: number; oldestSince: string | null };
  notInBooks: number;
  fbrConnection: FbrConnection | null;
  devices: EinvDevice[];
}

export interface EinvDocumentRow {
  docType: string;
  id: string;
  number: string | null;
  customerName: string | null;
  total: string;
  currency: string | null;
  einvStatus: string;
  statusText: string;
  posted: boolean;
  messages: string[];
}

export interface EinvRetryOutcome {
  einvStatus: string;
  statusText: string;
  posted: boolean;
  message: string | null;
}

const DOC_LABEL: Record<string, string> = {
  invoice: 'Invoice',
  debit_note: 'Debit note',
  credit_memo: 'Credit note',
};

/** "Invoice INV-2026-0007", or "Invoice (no number yet)" for a draft. */
export const documentName = (d: Pick<EinvDocumentRow, 'docType' | 'number'>): string =>
  `${DOC_LABEL[d.docType] ?? 'Document'} ${d.number ?? '(no number yet)'}`;

/** The pill's words: one or two, the full sentence is the server's statusText. */
const SHORT_STATUS: Record<string, string> = {
  issuing: 'Sending',
  pending: 'Waiting',
  paused: 'Paused',
  rejected: 'Rejected',
  invalid: 'Not sent',
  not_accepted: 'Not accepted',
  uncertain: 'Check IRIS',
  accepted: 'Accepted',
  cleared: 'Cleared',
  cleared_warn: 'Cleared',
  reported: 'Reported',
  reported_warn: 'Reported',
};
export const shortStatus = (status: string): string => SHORT_STATUS[status] ?? status;

const sum = (statuses: Record<string, number>, keys: string[]): number =>
  keys.reduce((n, k) => n + (statuses[k] ?? 0), 0);

export const einvCounts = (s: Pick<EinvSummary, 'statuses'>): { valid: number; needsFix: number } => ({
  valid: sum(s.statuses, VALID),
  needsFix: sum(s.statuses, NEEDS_FIX),
});

/**
 * Can support do anything about this document? Waiting ones can be checked or
 * sent again (identical content, so never issued twice) and a valid one that
 * missed the books can be posted. An `uncertain` one is the company's to
 * resolve: only they can see IRIS.
 */
export const canRetry = (d: Pick<EinvDocumentRow, 'einvStatus' | 'posted'>): boolean =>
  WAITING_STATUSES.includes(d.einvStatus) || (VALID.includes(d.einvStatus) && !d.posted);

/** A retry that left a valid e-invoice outside the books did not work. */
export const stillUnposted = (o: Pick<EinvRetryOutcome, 'einvStatus' | 'posted'>): boolean =>
  !o.posted && VALID.includes(o.einvStatus);

const DAY = 86_400_000;

/** How close a device certificate is to expiring, warned from 30 days. */
export const certificateState = (
  certNotAfter: string | null,
  now: number,
): { tone: 'ok' | 'soon' | 'expired'; daysLeft: number } | null => {
  if (!certNotAfter) return null;
  const left = new Date(certNotAfter).getTime() - now;
  if (Number.isNaN(left)) return null;
  const daysLeft = Math.floor(left / DAY);
  return { tone: left <= 0 ? 'expired' : daysLeft <= 30 ? 'soon' : 'ok', daysLeft };
};

/** "3 h", "2 days" since a moment, for how long something has waited. */
export const waitedFor = (since: string | null, now: number): string | null => {
  if (!since) return null;
  const minutes = Math.max(0, Math.floor((now - new Date(since).getTime()) / 60_000));
  if (Number.isNaN(minutes)) return null;
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} h` : `${Math.floor(hours / 24)} days`;
};

export const FBR_STATUS: Record<string, { label: string; tone: string; help: string }> = {
  setup: { label: 'Not connected', tone: 'draft', help: 'The owner pastes the FBR token in Settings › E-invoicing.' },
  testing: { label: 'Testing', tone: 'pending', help: 'A token is saved. The owner runs the FBR tests, then goes live.' },
  live: { label: 'Live', tone: 'active', help: 'Invoices go to FBR.' },
  paused: {
    label: 'Paused',
    tone: 'failed',
    help: 'FBR refused the token, so sending stopped. The owner gets a new token from IRIS and saves it.',
  },
  unavailable: { label: 'Not answering', tone: 'failed', help: 'The e-invoicing service did not answer. Try again in a minute.' },
};
