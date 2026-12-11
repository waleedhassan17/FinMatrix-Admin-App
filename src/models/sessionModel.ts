// ═══════════════════════════════════════════════════════
// FinMatrix — Signed-in device model
// ═══════════════════════════════════════════════════════
// One place the account is signed in: a phone running the app, a browser, an
// admin console. The server's GET /auth/sessions, as Settings → Signed-in devices uses
// it. Same shape as the FinMatrix app's and the web's.

export type SessionClient = 'app' | 'web' | 'admin-app' | 'admin-web' | 'unknown';
export type SessionPlatform = 'android' | 'ios' | 'web';

export interface SignedInDevice {
  id: string;
  /** The device asking: "This device". */
  current: boolean;
  client: SessionClient;
  platform: SessionPlatform | null;
  /** "Samsung SM-A515F", "Chrome on Windows", "Android phone". */
  deviceName: string;
  /** The app's version on that device, when it said. */
  appVersion: string | null;
  /** ISO timestamp of the sign-in. */
  signedInAt: string;
  /** ISO timestamp of its last sign-in or token refresh. */
  lastActiveAt: string;
}
