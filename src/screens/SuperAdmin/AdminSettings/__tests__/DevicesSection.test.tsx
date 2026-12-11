jest.mock('@expo/vector-icons', () => ({ Feather: 'Feather' }));
jest.mock('../../../../utils/alert', () => ({ Alert: { alert: jest.fn() } }));
jest.mock('../../../../components/admin/AdminUI', () => ({
  AdminInlineError: 'AdminInlineError',
  StatusPill: 'StatusPill',
}));
// useFocusEffect needs a navigator; under test, "focused" means "mounted".
jest.mock('@react-navigation/native', () => {
  const React = jest.requireActual('react');
  return { useFocusEffect: (cb: () => void) => React.useEffect(cb, [cb]) };
});
jest.mock('../../../../networks/auth/sessionsNetwork', () => {
  class SessionsError extends Error {
    status?: number;
    code?: string;
    constructor(message: string, status?: number, code?: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  }
  return {
    SessionsError,
    getSessionsAPI: jest.fn(),
    signOutSessionAPI: jest.fn(),
    signOutOtherSessionsAPI: jest.fn(),
  };
});

import React from 'react';
import { Text, TouchableOpacity } from 'react-native';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { DevicesSection } from '../DevicesSection';
import { Alert } from '../../../../utils/alert';
import * as net from '../../../../networks/auth/sessionsNetwork';

const api = net as jest.Mocked<typeof net>;
const alert = Alert.alert as jest.Mock;

const recent = new Date(Date.now() - 5 * 60_000).toISOString();
const row = (id: string, current = false) => ({
  id,
  current,
  client: 'admin-app',
  platform: 'android',
  deviceName: `Phone ${id}`,
  appVersion: '1.0.0',
  signedInAt: recent,
  lastActiveAt: recent,
});

const texts = (tree: ReactTestRenderer) => tree.root.findAllByType(Text).map(t => [t.props.children].flat().join(''));
const button = (tree: ReactTestRenderer, label: string) =>
  tree.root.findAllByType(TouchableOpacity).find(b => b.props.accessibilityLabel === label);

async function mount() {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<DevicesSection />);
  });
  return tree;
}

/** Press the confirm's destructive button. */
async function confirm() {
  const buttons = alert.mock.calls[alert.mock.calls.length - 1][2] as { style?: string; onPress?: () => Promise<void> }[];
  await act(async () => {
    await buttons.find(b => b.style === 'destructive')!.onPress!();
  });
}

// The first test pays for the cold render of the React Native tree, which on a
// busy machine can pass Jest's default 5 s.
jest.setTimeout(20_000);

beforeEach(() => jest.resetAllMocks());

describe('Settings → Signed-in devices', () => {
  it('lists this device first, then the others, with a sign-out on each other one', async () => {
    api.getSessionsAPI.mockResolvedValue({ success: true, data: [row('a'), row('here', true), row('b')] });
    const tree = await mount();
    const shown = texts(tree);
    expect(shown.indexOf('Phone here')).toBeLessThan(shown.indexOf('Phone a'));
    expect(button(tree, 'Sign out of Phone here')).toBeUndefined();
    expect(button(tree, 'Sign out of Phone a')).toBeTruthy();
    expect(button(tree, 'Sign out others')).toBeTruthy();
  });

  it('signs one device out after a confirm', async () => {
    api.getSessionsAPI.mockResolvedValue({ success: true, data: [row('here', true), row('a')] });
    api.signOutSessionAPI.mockResolvedValue(undefined);
    const tree = await mount();
    await act(async () => button(tree, 'Sign out of Phone a')!.props.onPress());
    expect(alert.mock.calls[0][0]).toBe('Sign out of Phone a?');
    await confirm();
    expect(api.signOutSessionAPI).toHaveBeenCalledWith('a');
    expect(texts(tree)).not.toContain('Phone a');
  });

  it('puts the device back and says why when it fails', async () => {
    api.getSessionsAPI.mockResolvedValue({ success: true, data: [row('here', true), row('a')] });
    api.signOutSessionAPI.mockRejectedValue(new net.SessionsError("You're offline"));
    const tree = await mount();
    await act(async () => button(tree, 'Sign out of Phone a')!.props.onPress());
    await confirm();
    expect(texts(tree)).toContain('Phone a');
    expect(alert).toHaveBeenLastCalledWith("Couldn't sign out of Phone a", "You're offline");
  });

  it('does not show against a server from before the list', async () => {
    api.getSessionsAPI.mockRejectedValue(new net.SessionsError('Not found', 404, 'NOT_FOUND'));
    const tree = await mount();
    expect(tree.toJSON()).toBeNull();
  });
});
