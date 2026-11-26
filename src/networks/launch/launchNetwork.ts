// ═══════════════════════════════════════════════════════
// FinMatrix Admin (app) — launch queues and demo requests
// ═══════════════════════════════════════════════════════
// What a reviewer does from a phone: decide held trials, approval and
// activation requests, see trials about to end, and call or WhatsApp demo
// prospects. Deeper work (extend a trial, delete an account, schedule a
// demo) opens the admin console. Failures keep the server's code.

import axios from 'axios';

import { api, extractErrorMessage } from '../network/apiHelpers';
import type { PlanTerms } from '../billing/superAdminNetwork';

export class LaunchApiError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

const call = async <T>(p: Promise<{ data: any }>): Promise<T> => {
  try {
    const res = await p;
    return (res.data?.data ?? res.data) as T;
  } catch (e) {
    const code = axios.isAxiosError(e) ? (e.response?.data as any)?.error?.code : undefined;
    throw new LaunchApiError(extractErrorMessage(e), code);
  }
};

export type TrialView = 'active' | 'held' | 'approvals' | 'activations' | 'ended';

export interface TrialRow {
  companyId: string;
  companyName: string;
  ownerName: string | null;
  ownerEmail: string | null;
  phone: string | null;
  status: string;
  fromDemo: boolean;
  endsAt: string | null;
  daysLeft: number | null;
  requestedPlan: string | null;
  requestedPlanLabel: string | null;
  approvalNote: string | null;
  submissionId: string | null;
  holdReason: string | null;
  activationRequestedPlan: string | null;
  activationRequestedPlanLabel: string | null;
  activationNote: string | null;
}

export const listTrials = (view: TrialView, opts: { endingWithinDays?: number; limit?: number } = {}) =>
  call<{ items: TrialRow[] }>(api.get('/admin/trials', { params: { view, limit: opts.limit ?? 50, ...(opts.endingWithinDays ? { endingWithinDays: opts.endingWithinDays } : {}) } }));

export interface TrialCounts {
  activeTrials: number;
  trialsEndingIn7Days: number;
  heldTrials: number;
  approvalRequests: number;
  activationRequests: number;
}
export const getTrialCounts = () => call<TrialCounts>(api.get('/admin/trials/counts'));

export const approveSubmission = (id: string, terms: PlanTerms = {}) =>
  call(api.patch(`/admin/payment-submissions/${id}/approve`, terms));
export const rejectSubmission = (id: string, reason: string) =>
  call(api.patch(`/admin/payment-submissions/${id}/reject`, { reason }));
export const approveCompany = (id: string, terms: PlanTerms) => call(api.patch(`/admin/companies/${id}/approve`, terms));
export const rejectCompany = (id: string, reason: string) => call(api.patch(`/admin/companies/${id}/reject`, { reason }));
export const suspendCompany = (id: string, reason: string) => call(api.patch(`/admin/companies/${id}/suspend`, { reason }));
export const reinstateCompany = (id: string) => call(api.patch(`/admin/companies/${id}/reinstate`, {}));

export interface OfferedPlan {
  key: string;
  label: string;
}
export const getOfferedPlans = async (): Promise<OfferedPlan[]> => {
  const raw = await call<any>(api.get('/super-admin/plans/public'));
  const list: any[] = Array.isArray(raw) ? raw : Array.isArray(raw?.plans) ? raw.plans : [];
  return list
    .map(p => ({ key: p.key ?? p.id ?? '', label: p.label ?? p.name ?? '' }))
    .filter(p => p.key && p.label);
};

export type DemoStatus = 'new' | 'contacted' | 'scheduled' | 'rescheduled' | 'no_show' | 'completed' | 'converted' | 'lost';
export interface DemoRequest {
  id: string;
  status: DemoStatus;
  fullName: string;
  businessName: string;
  phone: string;
  email: string;
  city: string;
  currentSystem: string | null;
  preferredSlotAt: string | null;
  scheduledAt: string | null;
  createdAt: string;
}
export const listDemoRequests = (status?: string) =>
  call<{ items: DemoRequest[]; counts: Partial<Record<DemoStatus, number>> }>(
    api.get('/admin/demo-requests', { params: { limit: 50, ...(status ? { status } : {}) } }),
  );
export const setDemoStatus = (id: string, status: DemoStatus) =>
  call(api.patch(`/admin/demo-requests/${id}/status`, { status }));
