// ═══════════════════════════════════════════════════════
// FinMatrix Admin — connectivity errors (what a dropped connection looks like)
// ═══════════════════════════════════════════════════════
// Kept out of apiHelpers.ts on purpose: dozens of tests mock that module with
// partial factories, and a helper added there would arrive as undefined in
// every screen those tests render.
//
// A connectivity failure is one where FinMatrix never answered: no response at
// all (no network, DNS, TLS, a timeout), or the proxy's 502/503/504 while the
// API is down. It is never a reason to sign anyone out, and its message says
// what the user can do about it.

import { looksOffline } from '../../services/connectivity';

export const OFFLINE_CODE = 'OFFLINE';
export const UNREACHABLE_CODE = 'UNREACHABLE';
export type ConnectivityCode = typeof OFFLINE_CODE | typeof UNREACHABLE_CODE;

export const OFFLINE_MESSAGE = 'No internet connection. Check your connection and try again.';
export const UNREACHABLE_MESSAGE = "Can't reach FinMatrix right now. Please try again in a moment.";
export const TIMEOUT_MESSAGE = 'FinMatrix took too long to answer. Check your connection and try again.';
/** Proxy answers that mean "the API is not there", not "the API refused". */
const GATEWAY_STATUSES = [502, 503, 504];

const statusOf = (e: any): number | undefined => e?.response?.status ?? e?.status;

/** True when FinMatrix never answered — see the header. */
export const isConnectivityError = (e: any): boolean => {
  if (!e) return false;
  if (e.code === OFFLINE_CODE || e.code === UNREACHABLE_CODE) return true;
  const status = statusOf(e);
  if (typeof status === 'number') return GATEWAY_STATUSES.includes(status);
  // An axios error with no response: the request never got an answer.
  return e.isAxiosError === true && !e.response;
};

/** OFFLINE when the phone's own connection is the likely cause, else UNREACHABLE. */
export const connectivityCode = (): ConnectivityCode =>
  looksOffline() ? OFFLINE_CODE : UNREACHABLE_CODE;

/**
 * The code for a connectivity failure `e`: a proxy 502/503/504 is always
 * UNREACHABLE (the phone reached the proxy); no answer depends on the phone.
 */
export const connectivityCodeFor = (e: any): ConnectivityCode =>
  e?.code === OFFLINE_CODE || e?.code === UNREACHABLE_CODE
    ? e.code
    : e?.response
      ? UNREACHABLE_CODE
      : connectivityCode();

/** The sentence for a request that got no answer. */
export const connectivityMessage = (e?: any): string => {
  if (looksOffline()) return OFFLINE_MESSAGE;
  const code = e?.code;
  if (code === 'ECONNABORTED' || code === 'ETIMEDOUT') return TIMEOUT_MESSAGE;
  return UNREACHABLE_MESSAGE;
};

/** True for the two sentences above, for screens that only kept the message. */
export const isConnectivityMessage = (message: unknown): boolean =>
  typeof message === 'string' &&
  (message === OFFLINE_MESSAGE || message === UNREACHABLE_MESSAGE || message === TIMEOUT_MESSAGE);

/**
 * The error a request is refused with when the phone has no network at all.
 * Shaped like an axios error with no response, so every existing check
 * (`!e.response`, axios.isAxiosError, extractErrorMessage) treats it as the
 * dropped connection it is.
 */
export const offlineRequestError = (config: unknown): Error =>
  Object.assign(new Error(OFFLINE_MESSAGE), {
    name: 'AxiosError',
    isAxiosError: true,
    code: 'ERR_OFFLINE',
    config,
    response: undefined,
    toJSON: () => ({ message: OFFLINE_MESSAGE, code: 'ERR_OFFLINE' }),
  });
