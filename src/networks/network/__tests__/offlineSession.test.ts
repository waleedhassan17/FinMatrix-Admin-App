// A dropped connection must never end a session. The 401-refresh path used to
// clear the tokens and announce "Session expired" whenever the refresh call
// failed for ANY reason — a weak signal while the token renewed signed the
// administrator out. Only a refusal from the server ends a session now.
// axios ships ESM that this Jest setup does not transform; the interceptors
// are captured from the mocked client.
jest.mock('expo/virtual/env', () => ({ env: process.env }));
jest.mock('axios', () => {
  const client = Object.assign(jest.fn(), {
    interceptors: { request: { use: jest.fn() }, response: { use: jest.fn() } },
  });
  const axios = {
    create: jest.fn(() => client),
    post: jest.fn(),
    isAxiosError: jest.fn((e: any) => e?.isAxiosError === true),
  };
  return { __esModule: true, default: axios, ...axios };
});
jest.mock('../../../utils/storageUtils', () => ({
  setTokens: jest.fn(),
  getAccessToken: jest.fn().mockResolvedValue('access-1'),
  getRefreshToken: jest.fn().mockResolvedValue('refresh-1'),
  setStoredCompanyId: jest.fn(),
  getStoredCompanyId: jest.fn().mockResolvedValue('co-1'),
  clearTokens: jest.fn(),
}));
jest.mock('../../../utils/authEvents', () => ({
  emitSessionExpired: jest.fn(),
  emitCompanyStatusStale: jest.fn(),
  emitRiderSeatLocked: jest.fn(),
  isIntentionalSignOut: jest.fn(() => false),
}));

import axios from 'axios';
import NetInfo from '@react-native-community/netinfo';
import { extractErrorCode, extractErrorMessage } from '../apiHelpers';
import { OFFLINE_MESSAGE, UNREACHABLE_MESSAGE } from '../networkErrors';
import { clearTokens, getRefreshToken, setTokens } from '../../../utils/storageUtils';
import { emitSessionExpired } from '../../../utils/authEvents';
import { __resetConnectivityForTests, startConnectivity } from '../../../services/connectivity';

// Captured before any clearAllMocks: the interceptors are installed at import.
const client = (axios.create as jest.Mock).mock.results[0].value;
const onRequest = client.interceptors.request.use.mock.calls[0][0] as (c: any) => Promise<any>;
const onError = client.interceptors.response.use.mock.calls[0][1] as (e: unknown) => Promise<unknown>;
const refresh = axios.post as jest.Mock;

const expired = (url = '/super-admin/companies') => ({
  isAxiosError: true,
  config: { url, headers: {} },
  response: { status: 401, data: { error: { code: 'UNAUTHORIZED' } } },
});
const noAnswer = () => Object.assign(new Error('Network Error'), { isAxiosError: true, config: {}, response: undefined });

/** Make NetInfo report a state, as the device would. */
const deviceSays = (isConnected: boolean, isInternetReachable: boolean | null = isConnected) => {
  const listener = (NetInfo.addEventListener as jest.Mock).mock.calls.at(-1)[0];
  listener({ isConnected, isInternetReachable, type: isConnected ? 'wifi' : 'none', details: null });
};

beforeEach(() => {
  jest.clearAllMocks();
  __resetConnectivityForTests();
  // The /health probe: FinMatrix down unless a test says otherwise.
  (global as any).fetch = jest.fn().mockRejectedValue(new TypeError('Network request failed'));
});

describe('401 refresh on a bad connection', () => {
  it('keeps the session when the refresh gets no answer', async () => {
    refresh.mockRejectedValueOnce(noAnswer());
    await expect(onError(expired())).rejects.toBeTruthy();
    expect(clearTokens).not.toHaveBeenCalled();
    expect(emitSessionExpired).not.toHaveBeenCalled();
  });

  it('keeps the session when the refresh endpoint is down or busy (5xx, 429)', async () => {
    refresh.mockRejectedValueOnce({ isAxiosError: true, response: { status: 502, data: '<!DOCTYPE html>' } });
    await expect(onError(expired())).rejects.toBeTruthy();
    refresh.mockRejectedValueOnce({ isAxiosError: true, response: { status: 429, data: {} } });
    await expect(onError(expired('/super-admin/stats'))).rejects.toBeTruthy();
    expect(clearTokens).not.toHaveBeenCalled();
    expect(emitSessionExpired).not.toHaveBeenCalled();
  });

  it('ends the session when the server refuses the refresh', async () => {
    refresh.mockRejectedValueOnce({
      isAxiosError: true,
      response: { status: 401, data: { success: false, error: { code: 'INVALID_TOKEN', message: 'Invalid or expired refresh token' } } },
    });
    const err: any = await onError(expired()).catch(e => e);
    expect(err.sessionEnded).toBe(true);
    expect(clearTokens).toHaveBeenCalled();
    expect(emitSessionExpired).toHaveBeenCalled();
  });

  it.each([
    ['a captive portal answering 200 with its own page', () => refresh.mockResolvedValueOnce({ data: '<html>Sign in to Wi-Fi</html>' })],
    ['a proxy answering 403 with HTML', () => refresh.mockRejectedValueOnce({ isAxiosError: true, response: { status: 403, data: '<html>Forbidden</html>' } })],
  ])('keeps the session when the refresh gets %s', async (_label, arrange) => {
    arrange();
    await expect(onError(expired())).rejects.toBeTruthy();
    expect(clearTokens).not.toHaveBeenCalled();
    expect(emitSessionExpired).not.toHaveBeenCalled();
  });

  it('gives the refresh call a time limit', async () => {
    refresh.mockRejectedValueOnce(Object.assign(new Error('timeout'), { isAxiosError: true, code: 'ECONNABORTED', response: undefined }));
    await expect(onError(expired())).rejects.toBeTruthy();
    expect(refresh.mock.calls[0][2]).toEqual({ timeout: 15_000 });
  });

  it('retries the request with the new token after a good refresh', async () => {
    refresh.mockResolvedValueOnce({ data: { data: { accessToken: 'a2', refreshToken: 'r2' } } });
    client.mockResolvedValueOnce({ data: 'ok' });
    await expect(onError(expired())).resolves.toEqual({ data: 'ok' });
    expect(setTokens).toHaveBeenCalledWith('a2', 'r2');
    expect(clearTokens).not.toHaveBeenCalled();
  });

  it('does not even try to refresh with no network, and keeps the session', async () => {
    startConnectivity();
    deviceSays(false);
    await expect(onError(expired())).rejects.toMatchObject({ message: OFFLINE_MESSAGE });
    expect(refresh).not.toHaveBeenCalled();
    expect(clearTokens).not.toHaveBeenCalled();
    expect(emitSessionExpired).not.toHaveBeenCalled();
  });
});

describe('requests with no network', () => {
  it('are refused at once with the offline message (no 30 s wait)', async () => {
    startConnectivity();
    deviceSays(false);
    const err = await onRequest({ url: '/super-admin/companies', headers: {} }).catch(e => e);
    expect(err.message).toBe(OFFLINE_MESSAGE);
    expect(err.isAxiosError).toBe(true);
    expect(err.response).toBeUndefined();
    expect(extractErrorCode(err)).toBe('OFFLINE');
    expect(extractErrorMessage(err)).toBe(OFFLINE_MESSAGE);
  });

  it('are sent normally once the network is back', async () => {
    startConnectivity();
    deviceSays(false);
    deviceSays(true);
    const config = await onRequest({ url: '/super-admin/companies', headers: {} });
    expect(config.headers.Authorization).toBe('Bearer access-1');
  });
});

describe('two refreshes at once', () => {
  it('make one refresh call: a 401 arriving while the first refresh reads the stored token waits for it', async () => {
    // Rotation: a second refresh with the same token is refused, and a
    // refusal ends the session. So the second one must wait, not race.
    let giveToken!: (t: string) => void;
    (getRefreshToken as jest.Mock).mockImplementationOnce(() => new Promise(r => (giveToken = r)));
    refresh.mockResolvedValueOnce({ data: { data: { accessToken: 'access-2', refreshToken: 'refresh-2' } } });
    client.mockResolvedValueOnce({ data: 'first' }).mockResolvedValueOnce({ data: 'second' });

    const first = onError(expired('/super-admin/companies'));
    const second = onError(expired('/super-admin/stats'));
    giveToken('refresh-1');

    await expect(first).resolves.toEqual({ data: 'first' });
    await expect(second).resolves.toEqual({ data: 'second' });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(clearTokens).not.toHaveBeenCalled();
    expect(emitSessionExpired).not.toHaveBeenCalled();
  });
});

describe('wording a request that got no answer', () => {
  it('says the phone is offline when it is', () => {
    startConnectivity();
    deviceSays(false);
    expect(extractErrorMessage(noAnswer())).toBe(OFFLINE_MESSAGE);
    expect(extractErrorCode(noAnswer())).toBe('OFFLINE');
  });

  it('says the network has no internet when Android says so and FinMatrix does not answer', async () => {
    startConnectivity();
    deviceSays(true, false);
    // The /health probe this starts fails (beforeEach): FinMatrix is not there either.
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect(extractErrorMessage(noAnswer())).toBe(OFFLINE_MESSAGE);
  });

  it("does not blame the phone when only Android's check fails: FinMatrix answers its probe", async () => {
    // Android checks against Google, which some networks block.
    (global as any).fetch = jest.fn().mockResolvedValue({ ok: true, status: 200 });
    startConnectivity();
    deviceSays(true, false);
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect(extractErrorMessage(noAnswer())).toBe(UNREACHABLE_MESSAGE);
    expect(extractErrorCode(noAnswer())).toBe('UNREACHABLE');
  });

  it('blames FinMatrix, not the phone, when the phone is online', () => {
    expect(extractErrorMessage(noAnswer())).toBe(UNREACHABLE_MESSAGE);
    expect(extractErrorCode(noAnswer())).toBe('UNREACHABLE');
  });

  it('reads a proxy 502/503/504 as FinMatrix unreachable', () => {
    const gateway = { isAxiosError: true, response: { status: 504, data: {} } };
    expect(extractErrorMessage(gateway)).toBe(UNREACHABLE_MESSAGE);
    expect(extractErrorCode(gateway)).toBe('UNREACHABLE');
  });

  it("keeps the server's own sentence for a real refusal", () => {
    const refused = { isAxiosError: true, response: { status: 409, data: { error: { code: 'DUPLICATE', message: 'Already exists' } } } };
    expect(extractErrorMessage(refused)).toBe('Already exists');
    expect(extractErrorCode(refused)).toBe('DUPLICATE');
  });
});
