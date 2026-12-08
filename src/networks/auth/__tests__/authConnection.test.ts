// A sign-in or session check the connection stopped is not a refusal. Sign-in
// used to say "Authentication failed" for no internet, and /auth/me lost the
// status the session bootstrap needs to tell a refusal (401) from a dropped
// connection, so it guessed from the message text.
jest.mock('../../network/apiHelpers', () => ({
  api: { get: jest.fn(), post: jest.fn() },
  setTokens: jest.fn(),
  setStoredCompanyId: jest.fn(),
  clearTokens: jest.fn(),
  getAccessToken: jest.fn().mockResolvedValue(null),
  extractErrorMessage: jest.fn((e: { message?: string }) => e?.message ?? 'Request failed'),
}));

import { api } from '../../network/apiHelpers';
import { AuthError, authLogin, authMe } from '../authNetwork';
import { __resetConnectivityForTests } from '../../../services/connectivity';

const noAnswer = () => Object.assign(new Error('Network Error'), { isAxiosError: true, response: undefined });

beforeEach(() => {
  jest.clearAllMocks();
  __resetConnectivityForTests();
});

describe('authLogin when FinMatrix does not answer', () => {
  it('throws an AuthError with a connection code, not a plain failure', async () => {
    (api.post as jest.Mock).mockRejectedValueOnce(noAnswer());
    const err = await authLogin({ signInInfo: { email: 'admin@example.com', password: 'x' } }).catch(e => e);
    expect(err).toBeInstanceOf(AuthError);
    expect(err.code).toBe('UNREACHABLE');
  });

  it('a proxy 503 is FinMatrix unreachable too', async () => {
    (api.post as jest.Mock).mockRejectedValueOnce({ isAxiosError: true, message: 'x', response: { status: 503, data: {} } });
    const err = await authLogin({ signInInfo: { email: 'admin@example.com', password: 'x' } }).catch(e => e);
    expect(err.code).toBe('UNREACHABLE');
  });

  it('wrong details stay a plain failure', async () => {
    (api.post as jest.Mock).mockRejectedValueOnce({
      isAxiosError: true,
      message: 'Invalid email or password',
      response: { status: 401, data: { error: { code: 'INVALID_CREDENTIALS' } } },
    });
    const err = await authLogin({ signInInfo: { email: 'admin@example.com', password: 'x' } }).catch(e => e);
    expect(err).not.toBeInstanceOf(AuthError);
  });
});

describe('authMe failures keep what the bootstrap decides on', () => {
  it('a refusal carries its status', async () => {
    (api.get as jest.Mock).mockRejectedValueOnce({
      isAxiosError: true,
      message: 'Unauthorized',
      response: { status: 401, data: { error: { code: 'UNAUTHORIZED' } } },
    });
    await expect(authMe()).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
  });

  it('no answer carries a connection code and no status', async () => {
    (api.get as jest.Mock).mockRejectedValueOnce(noAnswer());
    const err = await authMe().catch(e => e);
    expect(err.status).toBeUndefined();
    expect(err.code).toBe('UNREACHABLE');
  });

  it('passes the boot timeout through', async () => {
    (api.get as jest.Mock).mockResolvedValueOnce({ data: { data: { user: { id: 'u1', role: 'super_admin' } } } });
    await authMe({ timeout: 10_000 });
    expect(api.get).toHaveBeenCalledWith('/auth/me', { timeout: 10_000 });
  });
});
