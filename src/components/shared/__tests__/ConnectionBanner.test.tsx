// The connection strip: shown above every screen while offline or while
// FinMatrix isn't answering, "Back online" for a moment when it returns, and
// never for a network-handover blip. The screens below get a top inset of 0
// while it shows, since the strip already covers the status bar.
jest.mock('@expo/vector-icons', () => ({ Feather: 'Feather' }));
jest.mock('react-native-safe-area-context', () => {
  const R = jest.requireActual<typeof import('react')>('react');
  const insets = { top: 24, bottom: 16, left: 0, right: 0 };
  const SafeAreaInsetsContext = R.createContext(insets);
  // The native provider the screens get below the strip: a marker that
  // passes its children through.
  const SafeAreaProvider = ({ children }: { children: React.ReactNode }) =>
    R.createElement('SafeAreaProvider', { testID: 'below-banner' }, children);
  return {
    SafeAreaInsetsContext,
    SafeAreaProvider,
    useSafeAreaInsets: () => R.useContext(SafeAreaInsetsContext),
  };
});

import React from 'react';
import { Text } from 'react-native';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import NetInfo from '@react-native-community/netinfo';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ConnectionBanner, { RESTORED_MS, SHOW_DELAY_MS } from '../ConnectionBanner';
import {
  __resetConnectivityForTests,
  reportApiUnreachable,
  setHealthUrl,
  startConnectivity,
} from '../../../services/connectivity';

const fetchMock = jest.fn();

let mounts = 0;
const InsetProbe = () => {
  const { top } = useSafeAreaInsets();
  React.useEffect(() => {
    mounts += 1;
  }, []);
  return <Text testID="inset">{String(top)}</Text>;
};

const deviceSays = (isConnected: boolean) => {
  const listener = (NetInfo.addEventListener as jest.Mock).mock.calls.at(-1)[0];
  act(() => {
    listener({ isConnected, isInternetReachable: isConnected, type: isConnected ? 'wifi' : 'none', details: null });
  });
};

const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });
};

const advance = (ms: number) =>
  act(() => {
    jest.advanceTimersByTime(ms);
  });

const strip = (tree: ReactTestRenderer) => tree.root.findAll(n => n.props.testID === 'connection-banner' && typeof n.type === 'string');
const textOf = (tree: ReactTestRenderer) =>
  tree.root
    .findAllByType(Text)
    .map(t => t.props.children)
    .flat()
    .join(' | ');
const inset = (tree: ReactTestRenderer) => tree.root.findByProps({ testID: 'inset' }).props.children;

let tree: ReactTestRenderer;

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mounts = 0;
  __resetConnectivityForTests();
  (global as any).fetch = fetchMock;
  fetchMock.mockReset().mockResolvedValue({ ok: true, status: 200 });
  setHealthUrl('http://api.test/api/v1/health');
  startConnectivity();
  act(() => {
    tree = renderer.create(
      <ConnectionBanner>
        <InsetProbe />
      </ConnectionBanner>,
    );
  });
});

afterEach(() => {
  act(() => tree.unmount());
  __resetConnectivityForTests();
  jest.useRealTimers();
});

describe('ConnectionBanner', () => {
  it('shows nothing while online, and the screens keep the full top inset', () => {
    expect(strip(tree)).toHaveLength(0);
    expect(inset(tree)).toBe('24');
  });

  it('says "No internet connection" when the phone goes offline', () => {
    deviceSays(false);
    advance(SHOW_DELAY_MS);
    expect(strip(tree)).toHaveLength(1);
    expect(textOf(tree)).toContain('No internet connection');
    expect(textOf(tree)).toContain('Try again');
    // The strip covers the status bar; the screen below must not pad for it again.
    expect(inset(tree)).toBe('0');
  });

  it('ignores a blip shorter than the show delay (Wi-Fi → mobile data)', async () => {
    deviceSays(false);
    advance(SHOW_DELAY_MS / 2);
    deviceSays(true);
    await flush();
    advance(SHOW_DELAY_MS * 2);
    expect(strip(tree)).toHaveLength(0);
  });

  it('says "Back online" when the connection returns, then slides away', async () => {
    deviceSays(false);
    advance(SHOW_DELAY_MS);
    deviceSays(true);
    await flush();
    advance(0);
    expect(textOf(tree)).toContain('Back online');
    expect(textOf(tree)).not.toContain('Try again');
    advance(RESTORED_MS);
    expect(strip(tree)).toHaveLength(0);
    expect(inset(tree)).toBe('24');
  });

  it('gives the screens their own safe-area provider, and never remounts them as the strip comes and goes', async () => {
    // Native SafeAreaView screens measure the nearest provider: one below the
    // strip is what takes their status-bar inset away while it shows.
    const below = () => tree.root.findAll(n => n.props.testID === 'below-banner' && typeof n.type === 'string');
    expect(below()).toHaveLength(1);
    expect(below()[0].findByProps({ testID: 'inset' })).toBeTruthy();
    deviceSays(false);
    advance(SHOW_DELAY_MS);
    expect(below()).toHaveLength(1);
    deviceSays(true);
    await flush();
    advance(0);
    advance(RESTORED_MS);
    // A half-filled form under the strip survives the connection dropping.
    expect(mounts).toBe(1);
  });

  it("says FinMatrix can't be reached when the network works but the API does not answer", async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    act(() => reportApiUnreachable());
    await flush();
    advance(SHOW_DELAY_MS);
    expect(textOf(tree)).toContain("Can't reach FinMatrix right now");
  });
});
