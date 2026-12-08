// ═══════════════════════════════════════════════════════
// FinMatrix — Connectivity (is the phone online, and is FinMatrix answering?)
// ═══════════════════════════════════════════════════════
// One source of truth for the connection, read by the axios client (to fail
// fast and to word its errors), the top strip (ConnectionBanner), the session
// bootstrap and the screens' "You're offline" states.
//
// A plain module rather than Redux on purpose: the axios client must read it,
// and the client cannot import the store (store → slices → networks → client;
// see utils/authEvents.ts for the same constraint).
//
// Two signals make the state:
//   • the DEVICE — NetInfo. `isConnected === false` means no network at all
//     (airplane mode, Wi-Fi and data off). That is definitive, so requests
//     are refused at once instead of waiting out the 30 s timeout.
//   • the API — did FinMatrix answer? A request that got no answer (or a
//     502/503/504 from the proxy) triggers a probe of GET /health; only a
//     failed probe marks the API unreachable, so one slow report timing out
//     never flashes a false alarm.
//
//   online       device connected (or unknown) and the API answering
//   offline      no network — or a network without internet (Android's own
//                check says so) on which FinMatrix also isn't answering
//   unreachable  the network works but FinMatrix isn't answering
//
// While not online, /health is probed with backoff (2 s → 30 s) in the
// foreground. Probing our own server rather than trusting Android's Google
// check alone keeps this right in any country and behind captive Wi-Fi.

import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
import { AppState, type AppStateStatus } from 'react-native';

export type Connection = 'online' | 'offline' | 'unreachable';

/** Backoff between /health probes while not online; the last value repeats. */
export const PROBE_DELAYS_MS = [2_000, 5_000, 10_000, 20_000, 30_000];
/** A probe that has not answered by then counts as failed. */
export const PROBE_TIMEOUT_MS = 8_000;

// ─── State ──────────────────────────────────────────────
let deviceConnected: boolean | null = null; // null = not known yet
let internetReachable: boolean | null = null;
let apiReachable = true;
/** Why the API was last marked unreachable: the device dropped, or a probe failed. */
let lostBecause: 'device' | 'api' | null = null;
let connection: Connection = 'online';

let healthUrl: string | null = null;
let started = false;
let appActive = AppState.currentState !== 'background';

let probeTimer: ReturnType<typeof setTimeout> | null = null;
let probeAttempt = 0;
let probeInFlight: Promise<boolean> | null = null;

let unsubscribeNetInfo: (() => void) | null = null;
let appStateSub: { remove: () => void } | null = null;

const listeners = new Set<() => void>();
const reconnectListeners = new Set<() => void>();

// ─── Derivation ─────────────────────────────────────────
const derive = (): Connection => {
  if (deviceConnected === false) return 'offline';
  if (!apiReachable) {
    // The device has just come back but nothing has answered yet: keep
    // saying "offline" until the probe settles, rather than flashing
    // "Can't reach FinMatrix" for the second it takes.
    if (lostBecause === 'device') return 'offline';
    return internetReachable === false ? 'offline' : 'unreachable';
  }
  return 'online';
};

const recompute = () => {
  const next = derive();
  if (next === connection) return;
  const wasOnline = connection === 'online';
  connection = next;
  listeners.forEach(l => l());
  if (next === 'online' && !wasOnline) {
    stopProbing();
    reconnectListeners.forEach(l => l());
  } else if (next !== 'online') {
    scheduleProbe();
  }
};

// ─── Probe ──────────────────────────────────────────────
const stopProbing = () => {
  if (probeTimer) clearTimeout(probeTimer);
  probeTimer = null;
  probeAttempt = 0;
};

/** One GET /health. true when FinMatrix answered 2xx. */
const probeOnce = async (): Promise<boolean> => {
  if (!healthUrl) return true;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), PROBE_TIMEOUT_MS);
  try {
    const res = await fetch(healthUrl, {
      method: 'GET',
      cache: 'no-store',
      signal: controller?.signal,
    } as RequestInit);
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Probe now (single-flight) and fold the answer into the state. Resolves to
 * whether FinMatrix answered.
 */
export const probeNow = (): Promise<boolean> => {
  if (probeInFlight) return probeInFlight;
  probeInFlight = probeOnce()
    .then(ok => {
      if (ok) {
        apiReachable = true;
        lostBecause = null;
      } else if (deviceConnected !== false) {
        apiReachable = false;
        lostBecause = 'api';
      }
      recompute();
      // Still not online: book the next try, further out (unless the state
      // change above already booked it).
      if (!ok && connection !== 'online') scheduleProbe();
      return ok;
    })
    .finally(() => {
      probeInFlight = null;
    });
  return probeInFlight;
};

const scheduleProbe = () => {
  // Nothing to probe with no network (NetInfo says when it returns), and no
  // battery spent while the app is in the background.
  if (!started || deviceConnected === false || !appActive) return;
  if (probeTimer) return;
  const delay = PROBE_DELAYS_MS[Math.min(probeAttempt, PROBE_DELAYS_MS.length - 1)];
  probeAttempt += 1;
  probeTimer = setTimeout(() => {
    probeTimer = null;
    void probeNow();
  }, delay);
};

// ─── Inputs ─────────────────────────────────────────────
const onNetInfo = (s: NetInfoState) => {
  const wasConnected = deviceConnected;
  deviceConnected = typeof s.isConnected === 'boolean' ? s.isConnected : null;
  internetReachable = typeof s.isInternetReachable === 'boolean' ? s.isInternetReachable : null;

  if (deviceConnected === false) {
    // Nothing can reach FinMatrix now; remember why, so its return can be
    // confirmed by a probe before the strip says "Back online".
    apiReachable = false;
    lostBecause = 'device';
    stopProbing();
    recompute();
    return;
  }

  recompute();
  // Back on a network, or on one Android says has no internet: ask FinMatrix
  // directly instead of guessing.
  if (wasConnected === false || internetReachable === false || !apiReachable) {
    probeAttempt = 0;
    void probeNow();
  }
};

const onAppState = (state: AppStateStatus) => {
  const wasActive = appActive;
  appActive = state === 'active';
  if (appActive && !wasActive) {
    // NetInfo can miss changes made while the app slept.
    void NetInfo.refresh?.();
    if (connection !== 'online') {
      probeAttempt = 0;
      void probeNow();
    }
  } else if (!appActive) {
    stopProbing();
  }
};

/** Point the probe at the API. Called by the axios client with its base URL. */
export const setHealthUrl = (url: string) => {
  healthUrl = url;
};

/** Start listening. Idempotent; AppContainer calls it once. */
export const startConnectivity = () => {
  if (started) return;
  started = true;
  unsubscribeNetInfo = NetInfo.addEventListener(onNetInfo) ?? null;
  appStateSub = AppState.addEventListener('change', onAppState);
};

/** Stop listening (tests). */
export const stopConnectivity = () => {
  started = false;
  unsubscribeNetInfo?.();
  unsubscribeNetInfo = null;
  appStateSub?.remove();
  appStateSub = null;
  stopProbing();
};

/**
 * A request got an answer: FinMatrix is reachable. Cheap; the axios client
 * calls it on every response.
 */
export const reportApiOk = () => {
  if (apiReachable && lostBecause === null) return;
  apiReachable = true;
  lostBecause = null;
  recompute();
};

/**
 * A request got no answer (or a 502/503/504). Confirm with a probe before
 * telling anyone: one slow request is not an outage.
 */
export const reportApiUnreachable = () => {
  if (deviceConnected === false) return;
  void probeNow();
};

/** "Try again" on the strip or an offline state: ask now. */
export const retryNow = async (): Promise<boolean> => {
  try {
    const s = await NetInfo.refresh?.();
    if (s) onNetInfo(s);
  } catch {
    /* NetInfo unavailable — the probe below still answers */
  }
  probeAttempt = 0;
  return probeNow();
};

// ─── Reads ──────────────────────────────────────────────
export const getConnection = (): Connection => connection;
export const isOnline = (): boolean => connection === 'online';
/** No network at all — the one case where a request is refused before it is sent. */
export const isDeviceOffline = (): boolean => deviceConnected === false;
/**
 * For wording a failed request: true when the likely cause is the phone's own
 * connection (no network, or Android says this network has no internet)
 * rather than FinMatrix.
 *
 * Android's "no internet" comes from its own check against Google, which some
 * countries and company networks block while FinMatrix answers fine. So it
 * counts only once FinMatrix has stopped answering too: while the probe says
 * FinMatrix is there, a timeout says so, not "No internet connection".
 */
export const looksOffline = (): boolean =>
  connection === 'offline' || deviceConnected === false || (internetReachable === false && !apiReachable);

/** Change listener (useSyncExternalStore-compatible). */
export const subscribeConnection = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Fires once each time the connection comes back (not online → online). */
export const onReconnect = (listener: () => void): (() => void) => {
  reconnectListeners.add(listener);
  return () => {
    reconnectListeners.delete(listener);
  };
};

/**
 * The device's state right now, waiting at most `capMs` for NetInfo. Used at
 * cold start to skip a session check that cannot succeed. Never throws;
 * resolves null when NetInfo is slow or unavailable.
 */
export const fetchDeviceConnected = async (capMs = 1_500): Promise<boolean | null> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const s = await Promise.race([
      NetInfo.fetch(),
      new Promise<null>(resolve => {
        timer = setTimeout(() => resolve(null), capMs);
      }),
    ]);
    if (!s) return null;
    onNetInfo(s);
    return typeof s.isConnected === 'boolean' ? s.isConnected : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

/** Test-only: back to the initial state. */
export const __resetConnectivityForTests = () => {
  stopConnectivity();
  deviceConnected = null;
  internetReachable = null;
  apiReachable = true;
  lostBecause = null;
  connection = 'online';
  probeInFlight = null;
  appActive = true;
  listeners.clear();
  reconnectListeners.clear();
};
