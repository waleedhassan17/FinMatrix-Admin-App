// Raw → model for /admin/einvoicing. Every field is read defensively: an older
// or half-configured server must give a zero, never a white screen.

import type {
  EinvCountry,
  EinvDocumentRow,
  EinvRetryOutcome,
  EinvSummary,
} from '../models/einvoicingModel';

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const nstr = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** 'PK' or 'SA'; anything else is a country this build does not know. */
export const einvCountry = (v: unknown): EinvCountry | null => (v === 'PK' || v === 'SA' ? v : null);

const messageTexts = (v: unknown): string[] =>
  arr(v).map(m => str(obj(m).message)).filter(Boolean);

export const einvSummaryResponseSerializer = (res: any): EinvSummary => {
  const root = obj(res?.data ?? res);
  const company = obj(root.company);
  const waiting = obj(root.waiting);
  const fbr = root.fbrConnection ? obj(root.fbrConnection) : null;
  return {
    enabled: company.einvoicingEnabled === true,
    effective: company.effective === true,
    profileConnected: company.profileConnected === true,
    country: einvCountry(company.country),
    homeCurrency: str(company.homeCurrency, 'PKR'),
    availableCountries: arr(root.availableCountries).map(einvCountry).filter((c): c is EinvCountry => !!c),
    statuses: Object.fromEntries(Object.entries(obj(root.statuses)).map(([k, v]) => [k, num(v)])),
    waiting: { count: num(waiting.count), oldestSince: nstr(waiting.oldestSince) },
    notInBooks: num(root.notInBooks),
    fbrConnection: fbr
      ? { status: str(fbr.status, 'setup'), configured: fbr.configured === true, environment: nstr(fbr.environment) }
      : null,
    devices: arr(root.devices).map(raw => {
      const d = obj(raw);
      return { id: str(d.id), name: str(d.name, 'Device'), status: str(d.status), certNotAfter: nstr(d.certNotAfter) };
    }),
  };
};

/** The pagination sits beside `data`, not inside it. */
export const einvDocumentsResponseSerializer = (res: any): { rows: EinvDocumentRow[]; total: number } => {
  const rows = arr(res?.data).map(raw => {
    const d = obj(raw);
    return {
      docType: str(d.docType, 'invoice'),
      id: str(d.id),
      number: nstr(d.number),
      customerName: nstr(d.customerName),
      total: str(d.total, '0'),
      currency: nstr(d.currency),
      einvStatus: str(d.einvStatus),
      statusText: str(d.statusText),
      posted: d.posted === true,
      messages: messageTexts(d.messages),
    };
  });
  return { rows, total: num(obj(res?.pagination).total) || rows.length };
};

export const einvRetryResponseSerializer = (res: any): EinvRetryOutcome => {
  const o = obj(res?.data ?? res);
  return {
    einvStatus: str(o.einvStatus),
    statusText: str(o.statusText),
    posted: o.posted === true,
    message: messageTexts(o.messages)[0] ?? null,
  };
};
