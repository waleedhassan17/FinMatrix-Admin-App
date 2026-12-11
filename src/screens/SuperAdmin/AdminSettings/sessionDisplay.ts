// ═══════════════════════════════════════════════════════
// FinMatrix Admin — How a signed-in device reads
// ═══════════════════════════════════════════════════════
// The words and icon for one row of Settings → Signed-in devices. Pure, so
// the rules are tested without a screen. The FinMatrix app's
// screens/Settings/Devices/sessionDisplay says the same things.

import type { Feather } from '@expo/vector-icons';
import type { SignedInDevice } from '../../../models/sessionModel';

type FeatherName = keyof typeof Feather.glyphMap;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const shortDate = (then: Date, now: Date): string =>
  then.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(then.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
  });

/** "12m ago", "3h ago", "Yesterday", then a date: "Nov 2". */
function timeAgo(iso: string, now: Date): string {
  const then = new Date(iso);
  const t = then.getTime();
  const diff = now.getTime() - t;
  if (diff < HOUR) return `${Math.max(1, Math.floor(diff / MINUTE))}m ago`;
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (t >= startOfToday) return `${Math.floor(diff / HOUR)}h ago`;
  if (t >= startOfToday - DAY) return 'Yesterday';
  return shortDate(then, now);
}
/**
 * A device refreshes its session about every 15 minutes while it is in use,
 * so one heard from within 20 minutes is in use now.
 */
const ACTIVE_NOW_MS = 20 * MINUTE;

/** Which FinMatrix it is: "FinMatrix app 1.0.3", "FinMatrix on the web". */
export function appLabel(s: Pick<SignedInDevice, 'client' | 'appVersion'>): string {
  switch (s.client) {
    case 'app':
      return s.appVersion ? `FinMatrix app ${s.appVersion}` : 'FinMatrix app';
    case 'web':
      return 'FinMatrix on the web';
    case 'admin-app':
      return s.appVersion ? `FinMatrix Admin app ${s.appVersion}` : 'FinMatrix Admin app';
    case 'admin-web':
      return 'FinMatrix Admin on the web';
    default:
      return 'FinMatrix';
  }
}

/** "Active now", "Last active 3h ago", "Last active yesterday", "Last active Dec 4". */
export function activityLabel(
  s: Pick<SignedInDevice, 'current' | 'lastActiveAt'>,
  now: Date = new Date(),
): string {
  if (s.current) return 'Active now';
  const t = new Date(s.lastActiveAt).getTime();
  if (!s.lastActiveAt || Number.isNaN(t)) return '';
  if (now.getTime() - t < ACTIVE_NOW_MS) return 'Active now';
  const ago = timeAgo(s.lastActiveAt, now);
  return `Last active ${ago === 'Yesterday' ? 'yesterday' : ago}`;
}

/** "Signed in today", "Signed in yesterday", "Signed in Dec 4". */
export function signedInLabel(s: Pick<SignedInDevice, 'signedInAt'>, now: Date = new Date()): string {
  const then = new Date(s.signedInAt);
  if (!s.signedInAt || Number.isNaN(then.getTime())) return '';
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const t = then.getTime();
  if (t >= startOfToday) return 'Signed in today';
  if (t >= startOfToday - DAY) return 'Signed in yesterday';
  return `Signed in ${shortDate(then, now)}`;
}

/** One line under the device's name: "FinMatrix app 1.0.3 · Active now". */
export function detailLine(s: SignedInDevice, now: Date = new Date()): string {
  return [appLabel(s), activityLabel(s, now)].filter(Boolean).join(' · ');
}

export function deviceIcon(s: Pick<SignedInDevice, 'platform' | 'deviceName'>): FeatherName {
  if (/^ipad\b/i.test(s.deviceName)) return 'tablet';
  if (s.platform === 'web') return 'monitor';
  return 'smartphone';
}
