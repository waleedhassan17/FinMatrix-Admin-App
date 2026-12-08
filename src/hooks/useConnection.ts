// ═══════════════════════════════════════════════════════
// FinMatrix — connection hooks (React side of services/connectivity.ts)
// ═══════════════════════════════════════════════════════

import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import {
  getConnection,
  onReconnect,
  subscribeConnection,
  type Connection,
} from '../services/connectivity';

/** 'online' | 'offline' | 'unreachable', re-rendering when it changes. */
export const useConnection = (): Connection =>
  useSyncExternalStore(subscribeConnection, getConnection, getConnection);

/**
 * Run `fn` each time the connection comes back. For screens whose data went
 * stale while offline: the tab roots stay mounted, so they refresh even when
 * the user is on another tab, and the next look is current.
 *
 * Deliberately free of navigation hooks so shared components (ErrorBlock) can
 * use it outside a navigator, e.g. in tests.
 */
export const useOnReconnect = (fn: () => void) => {
  // The latest `fn`, kept in a ref so the subscription is made once and still
  // calls the current closure (updated after render, never during it).
  const latest = useRef(fn);
  useLayoutEffect(() => {
    latest.current = fn;
  });
  useEffect(() => onReconnect(() => latest.current()), []);
};
