// ═══════════════════════════════════════════════════════
// FinMatrix — Signed-in devices network
// ═══════════════════════════════════════════════════════
// The account's sessions (backend auth.controller: /auth/sessions). The user
// and "this device" come from the access token, so nothing here sends them.
//
// Returns raw axios bodies; sessionSerializer turns them into app shapes.
// A failure throws a SessionsError carrying the HTTP status and the server's
// code, so the screen can tell "already signed out" from a real failure.

import { api, extractErrorMessage } from '../network/apiHelpers';

export class SessionsError extends Error {
  status?: number;
  code?: string;
  constructor(message: string, status?: number, code?: string) {
    super(message);
    this.name = 'SessionsError';
    this.status = status;
    this.code = code;
  }
}

type HttpFailure = {
  response?: { status?: number; data?: { code?: string; error?: { code?: string } } };
};

const toSessionsError = (e: unknown): SessionsError => {
  const response = (e as HttpFailure | null)?.response;
  const code = response?.data?.error?.code ?? response?.data?.code;
  return new SessionsError(extractErrorMessage(e), response?.status, code);
};

export const getSessionsAPI = async (): Promise<unknown> => {
  try {
    const response = await api.get('/auth/sessions', { timeout: 15_000 });
    return response.data;
  } catch (e) {
    throw toSessionsError(e);
  }
};

/** Sign one device out. A 404 (SESSION_NOT_FOUND) means it was gone already. */
export const signOutSessionAPI = async (id: string): Promise<void> => {
  try {
    await api.delete(`/auth/sessions/${encodeURIComponent(id)}`, { timeout: 15_000 });
  } catch (e) {
    throw toSessionsError(e);
  }
};

/** Sign out of every other device; this one stays signed in. */
export const signOutOtherSessionsAPI = async (): Promise<unknown> => {
  try {
    const response = await api.post('/auth/sessions/sign-out-others', undefined, { timeout: 15_000 });
    return response.data;
  } catch (e) {
    throw toSessionsError(e);
  }
};
