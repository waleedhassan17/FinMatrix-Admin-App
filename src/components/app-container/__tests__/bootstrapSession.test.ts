// Opening the console must never sign the administrator out because of the
// connection. The
// old check matched the error TEXT against /network|timeout|abort/: a 502
// during a deploy, a 500 or a 429 at launch cleared the session. Only a
// refusal (401) from FinMatrix ends it now; anything else opens on the saved
// session and re-checks it when the connection returns.
jest.mock('../../../networks/auth/authNetwork', () => ({ authMe: jest.fn() }));
jest.mock('../../../utils/storageUtils', () => ({
  getAccessToken: jest.fn(),
  clearTokens: jest.fn(),
  setStoredCompanyId: jest.fn(),
}));

import NetInfo from '@react-native-community/netinfo';
import { authMe } from '../../../networks/auth/authNetwork';
import { clearTokens, getAccessToken } from '../../../utils/storageUtils';
import { __resetConnectivityForTests } from '../../../services/connectivity';
import { appContainerSlice, bootstrapSession, BOOTSTRAP_ME_TIMEOUT_MS } from '../appContainerSlice';

const me = authMe as jest.Mock;

const run = async () => {
  const dispatch = jest.fn();
  const action = await bootstrapSession()(dispatch, () => ({}), undefined);
  const types = dispatch.mock.calls.map(([a]) => a?.type).filter(Boolean);
  return { action: action as any, types };
};

const failure = (status?: number, code?: string, sessionEnded?: boolean) =>
  Object.assign(new Error('x'), { status, code, sessionEnded });

beforeEach(() => {
  jest.clearAllMocks();
  __resetConnectivityForTests();
  (getAccessToken as jest.Mock).mockResolvedValue('access-1');
  (NetInfo.fetch as jest.Mock).mockResolvedValue({ isConnected: true, isInternetReachable: true });
});

describe('bootstrapSession', () => {
  it('opens at once on the saved session when the phone has no network', async () => {
    (NetInfo.fetch as jest.Mock).mockResolvedValueOnce({ isConnected: false, isInternetReachable: false });
    const { action, types } = await run();
    expect(me).not.toHaveBeenCalled();
    expect(types).not.toContain('auth/signOut');
    expect(clearTokens).not.toHaveBeenCalled();
    expect(action.payload).toEqual({ restored: false, unverified: true });
  });

  it.each([
    ['no answer (offline)', failure(undefined, 'OFFLINE')],
    ['FinMatrix down', failure(undefined, 'UNREACHABLE')],
    ['a proxy 502 during a deploy', failure(502, 'UNREACHABLE')],
    ['a 500', failure(500)],
    ['a 429', failure(429, 'RATE_LIMIT')],
    ['a garbled body', new TypeError("Cannot read properties of undefined (reading 'user')")],
  ])('keeps the session on %s', async (_label, err) => {
    me.mockRejectedValueOnce(err);
    const { action, types } = await run();
    expect(types).not.toContain('auth/signOut');
    expect(clearTokens).not.toHaveBeenCalled();
    expect(action.payload.unverified).toBe(true);
  });

  it('signs out when FinMatrix refuses the session (its refresh was refused)', async () => {
    me.mockRejectedValueOnce(failure(401, 'INVALID_TOKEN', true));
    const { action, types } = await run();
    expect(types).toContain('auth/signOut');
    expect(clearTokens).toHaveBeenCalled();
    expect(action.payload.unverified).toBe(false);
  });

  it('keeps the session on a 401 page that did not come from FinMatrix', async () => {
    me.mockRejectedValueOnce(failure(401));
    const { action, types } = await run();
    expect(types).not.toContain('auth/signOut');
    expect(clearTokens).not.toHaveBeenCalled();
    expect(action.payload.unverified).toBe(true);
  });

  it('refreshes the user on success, with a bounded wait', async () => {
    me.mockResolvedValueOnce({ data: { user: { id: 'u1', role: 'super_admin' }, companyId: null } });
    const { action, types } = await run();
    expect(me).toHaveBeenCalledWith({ timeout: BOOTSTRAP_ME_TIMEOUT_MS });
    expect(types).toContain('auth/setUser');
    expect(action.payload).toEqual({ restored: true, unverified: false });
  });

  it('with no stored token, there is no session to keep', async () => {
    (getAccessToken as jest.Mock).mockResolvedValueOnce(null);
    const { types } = await run();
    expect(types).toContain('auth/signOut');
    expect(me).not.toHaveBeenCalled();
  });

  it('marks the app ready either way, and remembers an unverified session', () => {
    const reducer = appContainerSlice.reducer;
    const s1 = reducer(undefined, { type: bootstrapSession.fulfilled.type, payload: { restored: false, unverified: true } });
    expect(s1).toMatchObject({ isAppReady: true, sessionUnverified: true });
    const s2 = reducer(s1, { type: bootstrapSession.fulfilled.type, payload: { restored: true, unverified: false } });
    expect(s2.sessionUnverified).toBe(false);
    const s3 = reducer(s1, { type: 'auth/signOut' });
    expect(s3.sessionUnverified).toBe(false);
  });
});
