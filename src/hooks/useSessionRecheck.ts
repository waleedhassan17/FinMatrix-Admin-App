// ═══════════════════════════════════════════════════════
// FinMatrix — checking again a session the app opened without verifying
// ═══════════════════════════════════════════════════════
// A cold start whose /auth/me got no usable answer (slow, a 5xx, a 429) opens
// on the saved session rather than signing anyone out. If the phone was
// offline, the reconnect re-checks it. If it was ONLINE, the connection never
// goes away, so no reconnect ever comes: a role, plan or company change, or a
// session FinMatrix ended, would wait for the next cold start. So, while the
// session is unverified: check every minute, and on coming back to the
// foreground, while online, one check at a time, until one gets an answer.

import { useEffect, useLayoutEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { getConnection } from '../services/connectivity';

/** How often an unverified session is checked again. */
export const SESSION_RECHECK_MS = 60_000;

/** `recheck` runs the check and resolves when it has settled. */
export const useSessionRecheck = (unverified: boolean, recheck: () => Promise<unknown>): void => {
  const inFlight = useRef(false);
  // The latest `recheck`, updated after render (never during it), so the
  // timer is set up once per unverified stretch and still calls it.
  const latest = useRef(recheck);
  useLayoutEffect(() => {
    latest.current = recheck;
  });

  useEffect(() => {
    if (!unverified) return;
    const run = () => {
      if (inFlight.current) return;
      if (AppState.currentState !== 'active' || getConnection() !== 'online') return;
      inFlight.current = true;
      latest.current().finally(() => {
        inFlight.current = false;
      });
    };
    const timer = setInterval(run, SESSION_RECHECK_MS);
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') run();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [unverified]);
};
