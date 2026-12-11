import { devicesReducer, initialDevicesState, type DevicesState } from '../devicesReducer';
import { sessionListSerializer } from '../../../../serializers/sessionSerializer';
import { activityLabel, appLabel, signedInLabel } from '../sessionDisplay';
import type { SignedInDevice } from '../../../../models/sessionModel';

const row = (id: string, current = false): SignedInDevice => ({
  id,
  current,
  client: 'admin-app',
  platform: 'android',
  deviceName: `Phone ${id}`,
  appVersion: '1.0.0',
  signedInAt: '2026-12-01T09:00:00.000Z',
  lastActiveAt: '2026-12-11T09:00:00.000Z',
});

const loaded = (ids: string[]): DevicesState =>
  devicesReducer(initialDevicesState, {
    type: 'loaded',
    items: ids.map(id => row(id, id === 'here')),
  });
const ids = (s: DevicesState) => s.items.map(r => r.id);

describe('devicesReducer', () => {
  it('takes a signed-out device off at once, and keeps it off once done', () => {
    let s = devicesReducer(loaded(['here', 'a', 'b']), { type: 'signOutStart', id: 'a' });
    expect(ids(s)).toEqual(['here', 'b']);
    s = devicesReducer(s, { type: 'signOutDone', id: 'a' });
    expect(ids(s)).toEqual(['here', 'b']);
    expect(s.removed).toEqual({});
  });

  it('puts the row back where it was when the sign-out fails', () => {
    let s = devicesReducer(loaded(['here', 'a', 'b']), { type: 'signOutStart', id: 'a' });
    s = devicesReducer(s, { type: 'signOutFailed', id: 'a' });
    expect(ids(s)).toEqual(['here', 'a', 'b']);
  });

  it('does not bring a row back from a load made while its sign-out runs', () => {
    let s = devicesReducer(loaded(['here', 'a']), { type: 'signOutStart', id: 'a' });
    s = devicesReducer(s, { type: 'loaded', items: [row('here', true), row('a')] });
    expect(ids(s)).toEqual(['here']);
  });

  it('keeps only this device after signing out the others', () => {
    let s = devicesReducer(loaded(['here', 'a', 'b']), { type: 'othersStart' });
    expect(s.signingOutOthers).toBe(true);
    s = devicesReducer(s, { type: 'othersDone' });
    expect(ids(s)).toEqual(['here']);
    expect(s.signingOutOthers).toBe(false);
  });

  it('hides the section against a server from before the list', () => {
    const s = devicesReducer(initialDevicesState, { type: 'failed', error: 'x', unavailable: true });
    expect(s.status).toBe('unavailable');
  });

  it('keeps a list already shown when a reload fails', () => {
    const s = devicesReducer(loaded(['here', 'a']), { type: 'failed', error: 'offline' });
    expect(s.status).toBe('ready');
    expect(ids(s)).toEqual(['here', 'a']);
  });
});

describe('signed-in device display', () => {
  const now = new Date(2026, 11, 11, 15, 0, 0);
  it('reads the list this device first', () => {
    const list = sessionListSerializer({ success: true, data: [row('a'), row('here', true)] });
    expect(list.map(s => s.id)).toEqual(['here', 'a']);
  });
  it('names the console and the activity', () => {
    expect(appLabel({ client: 'admin-app', appVersion: '1.0.0' })).toBe('FinMatrix Admin app 1.0.0');
    expect(appLabel({ client: 'web', appVersion: null })).toBe('FinMatrix on the web');
    expect(activityLabel({ current: false, lastActiveAt: new Date(now.getTime() - 3 * 3_600_000).toISOString() }, now)).toBe(
      'Last active 3h ago',
    );
    expect(activityLabel({ current: false, lastActiveAt: new Date(2026, 11, 4).toISOString() }, now)).toBe('Last active Dec 4');
    expect(signedInLabel({ signedInAt: new Date(2026, 11, 10, 9).toISOString() }, now)).toBe('Signed in yesterday');
  });
});
