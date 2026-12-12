// ═══════════════════════════════════════════════════════
// FinMatrix Admin — E-invoicing support (/admin/einvoicing/*)
// ═══════════════════════════════════════════════════════

import { api, extractErrorMessage } from '../network/apiHelpers';
import type { EinvDocumentRow, EinvRetryOutcome, EinvSummary } from '../../models/einvoicingModel';
import {
  einvDocumentsResponseSerializer,
  einvRetryResponseSerializer,
  einvSummaryResponseSerializer,
} from '../../serializers/einvoicingSerializer';

const base = (companyId: string) => `/admin/einvoicing/companies/${companyId}`;

export const getEinvSummaryAPI = async (companyId: string): Promise<EinvSummary> => {
  try {
    const res = await api.get(`${base(companyId)}/summary`);
    return einvSummaryResponseSerializer(res.data);
  } catch (e: any) {
    throw new Error(extractErrorMessage(e));
  }
};

/** What needs a fix, or what is still on its way. Newest change first. */
export const listEinvDocumentsAPI = async (
  companyId: string,
  filter: { issues: true } | { status: string[] },
): Promise<{ rows: EinvDocumentRow[]; total: number }> => {
  try {
    const res = await api.get(`${base(companyId)}/documents`, {
      params: {
        ...('issues' in filter ? { issues: 'true' } : { status: filter.status.join(',') }),
        limit: 20,
      },
    });
    return einvDocumentsResponseSerializer(res.data);
  } catch (e: any) {
    throw new Error(extractErrorMessage(e));
  }
};

/** Unique per tap. The server refuses a retry without one. */
const newKey = (): string =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`;

export const retryEinvDocumentAPI = async (
  companyId: string,
  docType: string,
  id: string,
): Promise<EinvRetryOutcome> => {
  try {
    const res = await api.post(`${base(companyId)}/documents/${docType}/${id}/retry`, {}, {
      headers: { 'Idempotency-Key': newKey() },
    });
    return einvRetryResponseSerializer(res.data);
  } catch (e: any) {
    throw new Error(extractErrorMessage(e));
  }
};
