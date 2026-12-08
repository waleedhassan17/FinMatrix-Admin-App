// The connection monitor: what the strip says, when it probes FinMatrix, and
// that "back online" fires exactly once per outage.
import NetInfo from '@react-native-community/netinfo';
import {
  __resetConnectivityForTests,
  fetchDeviceConnected,
  getConnection,
  isDeviceOffline,
  looksOffline,
  onReconnect,
  PROBE_DELAYS_MS,
  reportApiOk,
  reportApiUnreachable,
  retryNow,
  setHealthUrl,
  startConnectivity,
  subscribeConnection,
} from '../connectivity';

const fetchMock = jest.fn();
const up = () => fetchMock.mockResolvedValue({ ok: true, status: 200 });
const down = () => fetchMock.mockRejectedValue(new TypeError('Network request failed'));

const deviceSays = (isConnected: boolean | null, isInternetReachable: boolean | null = isConnected) => {
  const listener = (NetInfo.addEventListener as jest.Mock).mock.calls.at(-1)[0];
  listener({ isConnected, isInternetReachable, type: isConnected ? 'wifi' : 'none', details: null });
};

/** Let pending promise callbacks (the probe) settle. */
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  __resetConnectivityForTests();
  (global as any).fetch = fetchMock;
  fetchMock.mockReset();
  up();
  setHealthUrl('http://api.test/api/v1/health');
  startConnectivity();
});

afterEach(() => {
  __resetConnectivityForTests();
  jest.useRealTimers();
});

describe('connection state', () => {
  it("does not blame the phone when only Android's own check fails and FinMatrix answers", async () => {
    // Android checks against Google, which some networks block.
    deviceSays(true, false);
    await settle();
    expect(getConnection()).toBe('online');
    expect(looksOffline()).toBe(false);

    // A slow request only books a probe: still FinMatrix's word that counts.
    reportApiUnreachable();
    expect(looksOffline()).toBe(false);
  });

  it('blames the phone when Android says no internet and FinMatrix does not answer', async () => {
    down();
    deviceSays(true, false);
    await settle();
    expect(getConnection()).toBe('offline');
    expect(looksOffline()).toBe(true);
  });

  it('starts online, so nothing shows before NetInfo has spoken', () => {
    expect(getConnection()).toBe('online');
    expect(isDeviceOffline()).toBe(false);
  });

  it('is offline the moment the device has no network, without asking the server', () => {
    deviceSays(false);
    expect(getConnection()).toBe('offline');
    expect(isDeviceOffline()).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('stays "offline" while the returning network is checked, then goes online', async () => {
    deviceSays(false);
    deviceSays(true);
    // Not "Can't reach FinMatrix" for the second the probe takes.
    expect(getConnection()).toBe('offline');
    await settle();
    expect(fetchMock).toHaveBeenCalledWith('http://api.test/api/v1/health', expect.objectContaining({ method: 'GET' }));
    expect(getConnection()).toBe('online');
  });

  it('says unreachable when the network works but FinMatrix does not answer', async () => {
    down();
    reportApiUnreachable();
    await settle();
    expect(getConnection()).toBe('unreachable');
  });

  it('says offline (not unreachable) on a network Android says has no internet', async () => {
    down();
    deviceSays(true, false);
    await settle();
    expect(getConnection()).toBe('offline');
    // …yet still lets requests try: only "no network at all" refuses them.
    expect(isDeviceOffline()).toBe(false);
  });

  it('trusts FinMatrix over Android: reachable API means online even if Android doubts it', async () => {
    deviceSays(true, false);
    await settle();
    expect(getConnection()).toBe('online');
  });

  it('does not raise the alarm for one slow request when the probe says FinMatrix is fine', async () => {
    reportApiUnreachable();
    await settle();
    expect(getConnection()).toBe('online');
  });

  it('any answered request clears "unreachable"', async () => {
    down();
    reportApiUnreachable();
    await settle();
    expect(getConnection()).toBe('unreachable');
    reportApiOk();
    expect(getConnection()).toBe('online');
  });

  it('notifies subscribers on each change only', () => {
    const l = jest.fn();
    subscribeConnection(l);
    deviceSays(false);
    deviceSays(false);
    expect(l).toHaveBeenCalledTimes(1);
  });
});

describe('reconnect', () => {
  it('fires once per outage, when FinMatrix answers again', async () => {
    const back = jest.fn();
    onReconnect(back);
    deviceSays(false);
    deviceSays(true);
    await settle();
    expect(back).toHaveBeenCalledTimes(1);
    deviceSays(true);
    await settle();
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('keeps probing with backoff while FinMatrix is down, and stops once it answers', async () => {
    down();
    reportApiUnreachable();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(PROBE_DELAYS_MS[0]);
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    jest.advanceTimersByTime(PROBE_DELAYS_MS[1]);
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(3);

    up();
    jest.advanceTimersByTime(PROBE_DELAYS_MS[2]);
    await settle();
    expect(getConnection()).toBe('online');
    const calls = fetchMock.mock.calls.length;
    jest.advanceTimersByTime(60_000);
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(calls);
  });

  it('does not probe with no network at all; NetInfo says when it returns', async () => {
    deviceSays(false);
    jest.advanceTimersByTime(60_000);
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('"Try again" asks right away', async () => {
    down();
    reportApiUnreachable();
    await settle();
    up();
    await expect(retryNow()).resolves.toBe(true);
    expect(getConnection()).toBe('online');
  });
});

describe('cold start', () => {
  it('reads the device state, capped so a slow NetInfo never holds the launch', async () => {
    (NetInfo.fetch as jest.Mock).mockResolvedValueOnce({ isConnected: false, isInternetReachable: false });
    await expect(fetchDeviceConnected()).resolves.toBe(false);
    expect(getConnection()).toBe('offline');

    (NetInfo.fetch as jest.Mock).mockReturnValueOnce(new Promise(() => undefined));
    const slow = fetchDeviceConnected(1_500);
    jest.advanceTimersByTime(1_500);
    await expect(slow).resolves.toBeNull();
  });
});
