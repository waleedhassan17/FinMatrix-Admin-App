// ═══════════════════════════════════════════════════════
// FinMatrix Admin (app) — people: find, suspend, reactivate
// ═══════════════════════════════════════════════════════
// Every login across every company. Suspending ends all of a person's
// sessions at once and refuses every way back in (sign-in, refresh, password
// reset) until they are reactivated; both are emailed to them. Deleting, and
// restoring a scheduled deletion, stay in the admin console.

import { api } from '../network/apiHelpers';
import { call } from './launchNetwork';
import type { DeletionSummary } from '../../models/superAdminModel';

export interface AdminUser {
  id: string;
  email: string | null;
  username: string | null;
  displayName: string;
  phone: string | null;
  role: string;
  isActive: boolean;
  isEmailVerified: boolean;
  suspendedAt: string | null;
  suspensionReason: string | null;
  createdAt: string;
  memberships: Array<{ companyId: string; companyName: string; role: string; isDemo?: boolean }> | null;
  /** A deletion waiting, running or failed; absent from an older server. */
  deletion?: DeletionSummary | null;
}

export interface UsersPage {
  items: AdminUser[];
  pagination: { page: number; limit: number; total: number; pages: number };
}

export const searchUsers = (params: { q?: string; page?: number; limit?: number }) =>
  call<UsersPage>(api.get('/admin/users', { params }));
export const suspendUser = (id: string, reason: string) => call(api.patch(`/admin/users/${id}/suspend`, { reason }));
/** Refused while a deletion is scheduled (DELETION_SCHEDULED): restore it in the console. */
export const reactivateUser = (id: string) => call(api.patch(`/admin/users/${id}/reinstate`, {}));
