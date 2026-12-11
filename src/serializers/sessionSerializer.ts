// ═══════════════════════════════════════════════════════
// FinMatrix — Signed-in device serializers
// ═══════════════════════════════════════════════════════
// GET /auth/sessions arrives as `{ success, data: [...] }`; the readers also
// take the bare list, and drop a row they cannot read rather than crash.

import type { SessionClient, SessionPlatform, SignedInDevice } from '../models/sessionModel';

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);

const CLIENTS: readonly SessionClient[] = ['app', 'web', 'admin-app', 'admin-web'];
const PLATFORMS: readonly SessionPlatform[] = ['android', 'ios', 'web'];

function listRows(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (!isObject(payload)) return [];
  const data = payload.data;
  if (Array.isArray(data)) return data;
  if (isObject(data) && Array.isArray(data.data)) return data.data;
  return [];
}

export function sessionSerializer(raw: unknown): SignedInDevice | null {
  if (!isObject(raw)) return null;
  const id = str(raw.id);
  if (!id) return null;
  const client = CLIENTS.find(c => c === raw.client) ?? 'unknown';
  const platform = PLATFORMS.find(p => p === raw.platform) ?? null;
  return {
    id,
    current: raw.current === true,
    client,
    platform,
    deviceName: str(raw.deviceName).trim() || 'Unknown device',
    appVersion: str(raw.appVersion).trim() || null,
    signedInAt: str(raw.signedInAt),
    lastActiveAt: str(raw.lastActiveAt),
  };
}

/** The list, this device first (the server already orders it so). */
export function sessionListSerializer(payload: unknown): SignedInDevice[] {
  const rows = listRows(payload)
    .map(sessionSerializer)
    .filter((s): s is SignedInDevice => s !== null);
  return [...rows.filter(s => s.current), ...rows.filter(s => !s.current)];
}

/** POST /auth/sessions/sign-out-others: `{ revoked }`, how many ended. */
export function revokedCountSerializer(payload: unknown): number {
  const inner = isObject(payload) && isObject(payload.data) ? payload.data : payload;
  const n = isObject(inner) ? inner.revoked : undefined;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
}
