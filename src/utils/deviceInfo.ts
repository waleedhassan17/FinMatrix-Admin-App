// ═══════════════════════════════════════════════════════
// FinMatrix Admin — What this device says about itself
// ═══════════════════════════════════════════════════════
// Sent with sign-in and every token refresh, so the account's list of
// signed-in devices can name this phone: "Samsung SM-A515F · FinMatrix Admin
// app 1.0.0". A label only: the server never refuses a sign-in over it, and a
// server that predates the list drops the field.
//
// React Native's own Platform constants, so no native module is added: Android
// reports its brand and model, iOS only whether it is a phone or a tablet.

import { Platform } from 'react-native';
import packageJson from '../../package.json';

export interface ClientDevice {
  client: 'admin-app';
  version: string;
  platform: 'android' | 'ios' | 'web';
  brand?: string;
  model?: string;
}

const text = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() ? v.trim() : undefined;

let cached: ClientDevice | null = null;

export function deviceInfo(): ClientDevice {
  if (cached) return cached;
  // The same version Settings → About shows.
  const version = (packageJson as { version: string }).version;
  const constants = ((Platform as { constants?: unknown }).constants ?? {}) as Record<string, unknown>;
  let device: ClientDevice;
  if (Platform.OS === 'android') {
    device = {
      client: 'admin-app',
      version,
      platform: 'android',
      brand: text(constants.Brand) ?? text(constants.Manufacturer),
      model: text(constants.Model),
    };
  } else if (Platform.OS === 'ios') {
    device = {
      client: 'admin-app',
      version,
      platform: 'ios',
      model: constants.interfaceIdiom === 'pad' ? 'iPad' : 'iPhone',
    };
  } else {
    // The web build: the server names the browser from its User-Agent.
    device = { client: 'admin-app', version, platform: 'web' };
  }
  cached = device;
  return device;
}

/** For tests: forget the cached answer. */
export function resetDeviceInfoForTests(): void {
  cached = null;
}
