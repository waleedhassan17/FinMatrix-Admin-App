// ═══════════════════════════════════════════════════════
// FinMatrix Admin (app) — applications for full access, business labels
// ═══════════════════════════════════════════════════════
//   GET   /admin/applications?status=&label=&search=&page=   the list
//   GET   /admin/applications/counts                         badge + chips
//   GET   /admin/applications/:id                            one application
//   GET   /admin/companies/:id/applications                  a company's
//   PATCH /admin/companies/label { companyIds, label }       real / tester / not reviewed
//
// An application is decided through the decision it names (`decision`): a
// sign-up through approveCompany / rejectCompany, an activation through
// approveSubmission / rejectSubmission (launchNetwork). Mirrors the admin web
// console's applicationsNetwork.ts.

import { api } from '../network/apiHelpers';
import type { CompanyLabel } from '../../models/companyLabel';
import { call } from './launchNetwork';

export type ApplicationStatus = 'submitted' | 'approved' | 'rejected';
export type ApplicationPath = 'signup' | 'activation';
/** customers (default) leaves testers out; all includes them. */
export type ApplicationLabelFilter = 'customers' | 'real' | 'unreviewed' | 'tester' | 'all';

export interface ApplicationRow {
  id: string;
  companyId: string;
  companyName: string;
  businessName: string | null;
  accountLabel: CompanyLabel;
  path: ApplicationPath;
  stageLabel: string;
  status: ApplicationStatus;
  requestedPlan: string | null;
  requestedPlanLabel: string | null;
  detailsGiven: boolean;
  sizeSummary: string | null;
  volumeSummary: string | null;
  contactName: string | null;
  contactPhone: string | null;
  ownerName: string | null;
  ownerEmail: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export const listApplications = (params: {
  status?: ApplicationStatus;
  label?: ApplicationLabelFilter;
  search?: string;
  page?: number;
  limit?: number;
}) =>
  call<{ items: ApplicationRow[]; pagination: { page: number; limit: number; total: number; pages: number } }>(
    api.get('/admin/applications', { params: { limit: 50, ...params } }),
  );

export interface ApplicationCounts {
  /** New applications, testers left out: the badge. */
  submitted: number;
  submittedReal: number;
  submittedUnreviewed: number;
  submittedTesters: number;
  approved: number;
  rejected: number;
}
export const getApplicationCounts = () => call<ApplicationCounts>(api.get('/admin/applications/counts'));

export interface AnswerSection {
  key: 'business' | 'size' | 'volume' | 'contact';
  title: string;
  lines: Array<{ label: string; value: string | null }>;
}

export interface ApplicationDetail {
  application: {
    id: string;
    path: ApplicationPath;
    stageLabel: string;
    status: ApplicationStatus;
    requestedPlan: string | null;
    requestedPlanLabel: string | null;
    note: string | null;
    detailsGiven: boolean;
    contact: { name: string | null; role: string | null; phone: string | null; email: string | null; time: string | null };
    sections: AnswerSection[];
    createdAt: string;
    decidedAt: string | null;
    decisionNote: string | null;
  };
  company: {
    id: string;
    name: string;
    createdAt: string;
    suspended: boolean;
    isDemo: boolean;
    accountLabel: CompanyLabel;
    owner: { name: string | null; email: string | null; phone: string | null; emailVerified: boolean };
  };
  evidence: {
    daysSinceSignup: number;
    trial: { running: boolean; endsAt: string | null; convertedAt: string | null } | null;
    plan: { label: string; endsAt: string | null } | null;
    lastActiveAt: string | null;
    activeDaysLast30: number;
    activeMinutesLast30: number;
    members: number;
    invoices: number;
    customers: number;
    items: number;
    fromDemo: boolean;
  };
  trialEligibility: { eligible: boolean; message: string | null } | null;
  /** What approves or rejects it; null once decided. */
  decision: { kind: 'company' | 'submission'; id: string } | null;
  history: Array<{ id: string; stageLabel: string; status: ApplicationStatus; createdAt: string; decisionNote: string | null }>;
}
export const getApplication = (id: string) => call<ApplicationDetail>(api.get(`/admin/applications/${id}`));

export interface CompanyApplication {
  id: string;
  stageLabel: string;
  status: ApplicationStatus;
  requestedPlanLabel: string | null;
  detailsGiven: boolean;
  sizeSummary: string | null;
  createdAt: string;
}
export const getCompanyApplications = (companyId: string) =>
  call<CompanyApplication[] | { items: CompanyApplication[] }>(api.get(`/admin/companies/${companyId}/applications`)).then(
    r => (Array.isArray(r) ? r : (r.items ?? [])),
  );

export interface LabelResult {
  label: CompanyLabel;
  labelText: string;
  updated: number;
  unchanged: number;
  missing: string[];
}
export const setCompanyLabels = (companyIds: string[], label: CompanyLabel) =>
  call<LabelResult>(api.patch('/admin/companies/label', { companyIds, label }));
