// ═══════════════════════════════════════════════════════
// FinMatrix — API Infrastructure (Production)
// ═══════════════════════════════════════════════════════

import { Platform } from 'react-native';
import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import {
  setTokens,
  getAccessToken,
  getRefreshToken,
  setStoredCompanyId,
  getStoredCompanyId,
  clearTokens,
} from '../../utils/storageUtils';
import {
  emitSessionExpired,
  emitCompanyStatusStale,
  emitRiderSeatLocked,
  isIntentionalSignOut,
} from '../../utils/authEvents';
import {
  isDeviceOffline,
  reportApiOk,
  reportApiUnreachable,
  setHealthUrl,
} from '../../services/connectivity';
import {
  connectivityCode,
  connectivityMessage,
  isConnectivityError,
  offlineRequestError,
  UNREACHABLE_CODE,
  UNREACHABLE_MESSAGE,
} from './networkErrors';
import { deviceInfo } from '../../utils/deviceInfo';

// ★ BACKEND BASE URL ★
// Production by default, so a normal build is unchanged. Override to run
// against a backend you are still working on — otherwise every request goes
// to production and a server-side change cannot be tested before it ships:
//
//   EXPO_PUBLIC_API_URL=http://localhost:3000/api/v1 npm run web
//
// On a physical device use the machine's LAN address, not localhost, since
// localhost there resolves to the phone itself.
// Expo inlines EXPO_PUBLIC_* at build time, so this must stay a static read
// of process.env rather than a computed key.
export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL?.trim() ||
  'https://finmatrix-api.duckdns.org/api/v1';

// The connection monitor asks this public, unthrottled liveness route whether
// FinMatrix is answering (services/connectivity.ts).
setHealthUrl(`${API_BASE_URL}/health`);

// Token/company storage lives in utils/storageUtils.ts (Consultant_Mobile
// convention); re-exported here so the domain network files keep importing
// everything they need from the shared client module.
export {
  setTokens,
  getAccessToken,
  getRefreshToken,
  setStoredCompanyId,
  getStoredCompanyId,
  clearTokens,
};

// ─── Axios Instance ─────────────────────────────────
export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  headers: { 'Content-Type': 'application/json' },
});

// ─── Request Interceptor ────────────────────────────
api.interceptors.request.use(
  async (config: InternalAxiosRequestConfig) => {
    // No network at all (airplane mode, Wi-Fi and data off): refuse now with
    // the offline message instead of letting the request wait out the
    // timeout. Only NetInfo's definitive "not connected" does this; a network
    // Android merely suspects has no internet still gets to try.
    if (isDeviceOffline()) {
      throw offlineRequestError(config);
    }
    const token = await getAccessToken();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    const companyId = await getStoredCompanyId();
    if (companyId) {
      config.headers['x-company-id'] = companyId;
    }
    return config;
  },
  error => Promise.reject(error),
);

// ─── Response Interceptor (401 refresh logic) ───────
let isRefreshing = false;
let failedQueue: Array<{ resolve: (v: any) => void; reject: (e: any) => void }> = [];

const processQueue = (error: any, token: string | null = null) => {
  failedQueue.forEach(({ resolve, reject }) => {
    if (error) {
      reject(error);
    } else {
      resolve(token);
    }
  });
  failedQueue = [];
};

/** How long a refresh may take; with no limit an unanswered one held every request. */
const REFRESH_TIMEOUT_MS = 15_000;

/**
 * FinMatrix's own error body, `{ success: false, error: { code } }`. A Wi-Fi
 * sign-in page, a proxy or a carrier's page never sends one.
 */
const isFinMatrixError = (data: unknown): boolean =>
  typeof (data as { error?: { code?: unknown } } | null)?.error?.code === 'string';

/**
 * A refresh FinMatrix REFUSED (the session is over) versus one that never got
 * an answer, or got one from something other than FinMatrix. Only FinMatrix
 * saying no may end the session: a 400/401/403 in its own error body. A
 * dropped signal while the token renewed, or a captive portal's page, used to
 * sign the administrator out.
 */
const refusedRefresh = (e: any): boolean => {
  if (e?.refreshRefused) return true;
  const status = e?.response?.status;
  return (status === 400 || status === 401 || status === 403) && isFinMatrixError(e?.response?.data);
};

const refusal = (message: string): Error => Object.assign(new Error(message), { refreshRefused: true });

/** Marks the error callers get when FinMatrix ended the session (the boot check reads it). */
const markSessionEnded = (e: unknown): void => {
  if (e && typeof e === 'object') Object.assign(e, { sessionEnded: true });
};

/** Answered requests mean FinMatrix is reachable; unanswered ones get checked. */
const reportOutcome = (error: AxiosError | null) => {
  if (!error) {
    reportApiOk();
  } else if (isConnectivityError(error)) {
    reportApiUnreachable();
  } else if (error.response) {
    reportApiOk();
  }
};

api.interceptors.response.use(
  response => {
    reportOutcome(null);
    return response;
  },
  async (error: AxiosError) => {
    reportOutcome(error);
    const originalRequest = error.config as InternalAxiosRequestConfig & { _retry?: boolean };

    // Skip refresh for auth endpoints — a 401 there IS the real error
    const url = originalRequest?.url ?? '';
    const isAuthRoute = url.includes('/auth/signin') || url.includes('/auth/signup') || url.includes('/auth/refresh-token');

    // ── Company no longer active (server gate) ──────────────────────────
    // CompanyGuard 403s every business request once the company stops being
    // active — subscription lapsed (enforced live, ahead of the billing
    // cron), deactivated, or un-approved. Redux only learns companyStatus at
    // signin / cold start, so without this the user would stay on dead
    // screens until the next restart. The handler (AppContainer) re-fetches
    // /auth/me and the navigator routes to the matching gate screen.
    if (error.response?.status === 403) {
      const body: any = error.response.data;
      const code = body?.error?.code ?? body?.code;
      if (code === 'COMPANY_NOT_ACTIVE') {
        emitCompanyStatusStale();
      } else if (code === 'RIDER_SEAT_LOCKED') {
        emitRiderSeatLocked(
          body?.error?.message ??
            "Your company's plan doesn't include your rider seat right now. Ask your manager.",
        );
      }
    }

    // The user just signed out on purpose: a 401 on a request still in flight
    // is expected. Refreshing would fail (its token was revoked), and a late
    // failure could clear the tokens of a sign-in made moments later.
    if (error.response?.status === 401 && !isAuthRoute && isIntentionalSignOut()) {
      return Promise.reject(error);
    }

    // Only attempt refresh on 401 and if we haven't already retried
    if (error.response?.status === 401 && !originalRequest._retry && !isAuthRoute) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        }).then(token => {
          originalRequest.headers.Authorization = `Bearer ${token}`;
          return api(originalRequest);
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const refreshToken = await getRefreshToken();
        if (!refreshToken) {
          throw refusal('No refresh token');
        }
        if (isDeviceOffline()) {
          // Nothing to ask: keep the session and report the phone offline.
          throw offlineRequestError(originalRequest);
        }
        const { data } = await axios.post(
          `${API_BASE_URL}/auth/refresh-token`,
          // Keeps this phone's row in "Signed-in devices" current (an older server drops it).
          { refreshToken, device: deviceInfo() },
          { timeout: REFRESH_TIMEOUT_MS },
        );
        const pair = data?.data ?? data;
        if (!pair?.accessToken || !pair?.refreshToken) {
          // Not FinMatrix's answer (a Wi-Fi sign-in page answers 200 with its
          // own HTML): the request may never have reached FinMatrix, so the
          // session is kept and this fails as unreachable.
          throw Object.assign(new Error(UNREACHABLE_MESSAGE), { code: UNREACHABLE_CODE });
        }
        const newAccess = pair.accessToken;
        const newRefresh = pair.refreshToken;
        await setTokens(newAccess, newRefresh);
        processQueue(null, newAccess);
        originalRequest.headers.Authorization = `Bearer ${newAccess}`;
        return api(originalRequest);
      } catch (refreshError) {
        if (refusedRefresh(refreshError)) markSessionEnded(refreshError);
        processQueue(refreshError, null);
        if (!refusedRefresh(refreshError)) {
          // The refresh never got an answer, or the API is down or busy. The
          // session is fine; the connection is not. Keep the tokens (the next
          // request refreshes again once FinMatrix answers) and fail this
          // request as the connectivity error it is.
          if (isConnectivityError(refreshError)) reportApiUnreachable();
          return Promise.reject(refreshError);
        }
        await clearTokens();
        // Tell the app the session is gone so it dispatches signOut() and
        // returns to sign-in (handler registered in AppContainer). Without
        // this, Redux stays "authenticated" on screens whose every request
        // now fails until the next cold start. Skipped for the signout
        // endpoint itself — that flow already resets the store, and the
        // "Session expired" toast would be wrong during an intentional
        // sign-out.
        if (!url.includes('/auth/signout') && !url.includes('/auth/logout')) {
          emitSessionExpired();
        }
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  },
);

// ─── Error Extractor ────────────────────────────────
export const extractErrorMessage = (error: any): string => {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const data = error.response?.data;

    // No answer at all: no network, a timeout, DNS/TLS failure. Say which.
    if (!error.response) return connectivityMessage(error);

    // If backend returned HTML (e.g. Heroku error page), don't try to parse it
    if (typeof data === 'string' && data.includes('<!DOCTYPE')) {
      if (status === 502 || status === 503 || status === 504) return UNREACHABLE_MESSAGE;
      if (status === 500) return 'Internal server error. Please try again later.';
      return `Server error (${status}). Please try again later.`;
    }

    // NestJS standard: { error: { message: '...' } }
    const serverMsg = data?.error?.message;
    if (serverMsg) return serverMsg;
    // NestJS validation pipe: { message: '...' } or { message: ['...'] }
    if (data?.message) {
      return Array.isArray(data.message) ? data.message.join(', ') : String(data.message);
    }
    if (status === 401) return 'Invalid email or password.';
    if (status === 429) return 'Too many requests. Please wait a moment.';
    if (status === 403) return 'You do not have permission for this action.';
    if (status === 404) return 'Resource not found.';
    if (status === 502 || status === 503 || status === 504) return UNREACHABLE_MESSAGE;
    if (status === 500) return 'Internal server error. Please try again later.';
  }
  return error?.message || 'An unexpected error occurred.';
};

// ─── Error Code Extractor ───────────────────────────
// The message alone cannot be branched on: the server's code, or OFFLINE /
// UNREACHABLE when FinMatrix never answered, so a screen can tell a dropped
// connection from a refusal (networks/network/networkErrors.ts).
export const extractErrorCode = (error: any): string | undefined => {
  if (axios.isAxiosError(error)) {
    if (!error.response) return connectivityCode();
    const data: any = error.response?.data;
    // NestJS standard is { error: { code } }; some handlers put it at the top.
    const code = data?.error?.code ?? data?.code;
    if (!code && isConnectivityError(error)) return UNREACHABLE_CODE;
    return code;
  }
  return error?.code;
};
