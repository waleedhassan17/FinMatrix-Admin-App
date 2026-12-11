// ═══════════════════════════════════════════════════════
// FinMatrix — App Container Slice (createAppSlice pattern)
// ═══════════════════════════════════════════════════════
// Holds app-level state: readiness and the session bootstrap. The connection
// itself lives in services/connectivity.ts (the axios client must read it, and
// cannot import the store).
// Lives alongside AppContainer.tsx in components/app-container/

import type { PayloadAction } from '@reduxjs/toolkit';
import { createAppSlice } from '../../store/createAppSlice';
import { authMe, type AuthMeError } from '../../networks/auth/authNetwork';
import { getAccessToken, clearTokens, setStoredCompanyId } from '../../utils/storageUtils';
import { setUser, signOut } from '../../screens/Auth/authSlice';
import { fetchDeviceConnected } from '../../services/connectivity';

/** The cold-start /auth/me waits at most this long before the app opens on
 *  the saved session (a network that hangs rather than fails). */
export const BOOTSTRAP_ME_TIMEOUT_MS = 10_000;

export interface AppContainerSliceState {
  error: string;
  status: 'idle' | 'loading' | 'failed';
  isAppReady: boolean;
  /**
   * The app opened on the saved session without FinMatrix confirming it
   * (offline, or the API did not answer). AppContainer re-runs the bootstrap
   * when the connection returns, every minute while online and on return to
   * the foreground, until it answers.
   */
  sessionUnverified: boolean;
}

const initialState: AppContainerSliceState = {
  error: '',
  status: 'idle',
  isAppReady: false,
  sessionUnverified: false,
};

export const appContainerSlice = createAppSlice({
  name: 'appContainer',
  initialState,
  reducers: create => ({
    setAppIsReady: create.reducer(
      (state, action: PayloadAction<boolean>) => {
        state.isAppReady = action.payload;
      },
    ),
    setAppError: create.reducer(
      (state, action: PayloadAction<string>) => {
        state.error = action.payload;
      },
    ),
    clearAppError: create.reducer(state => {
      state.error = '';
    }),

    /**
     * Session restore (Consultant_Mobile's fetchMe pattern): on cold start,
     * if an access token is stored, refresh the current user from
     * GET /auth/me — the user goes straight to their view without signing
     * in again until the token is invalid/expired. The axios client already
     * attaches the Bearer token and silently refreshes on 401 via the
     * stored refresh token, so this call also rolls expired access tokens.
     *
     *   token missing        → app ready, unauthenticated (sign-in)
     *   phone has no network → don't wait on a request that cannot succeed:
     *                          open on the saved session now, re-check later
     *   authMe OK            → auth slice hydrated with the FRESH user
     *                          (role may have changed server-side) → straight in
     *   authMe 401           → FinMatrix refused the session: tokens
     *                          cleared, signed out → sign-in
     *   anything else        → no answer, a timeout, 5xx, 429, a garbled
     *                          body: keep the saved session (the connection
     *                          is the problem, not the administrator) and
     *                          re-check when the connection returns
     *
     * Only a refusal signs anyone out. The old test matched the error TEXT
     * against /network|timeout|abort/, so a 502 during a deploy or a 429
     * signed the administrator out on launch.
     */
    bootstrapSession: create.asyncThunk(
      async (_: void, { dispatch }) => {
        const token = await getAccessToken();
        if (!token) {
          // No token ⇒ no session. Also reconciles a stale persisted
          // isAuthenticated (tokens wiped outside a normal sign-out).
          dispatch(signOut());
          return { restored: false as const, unverified: false };
        }
        if ((await fetchDeviceConnected()) === false) {
          return { restored: false as const, unverified: true };
        }
        try {
          const me = await authMe({ timeout: BOOTSTRAP_ME_TIMEOUT_MS });
          const user = me?.data?.user;
          if (!user) throw new Error('Empty /auth/me response');
          if (me.data.companyId) {
            await setStoredCompanyId(me.data.companyId);
          }
          dispatch(setUser({ ...user, companyId: me.data.companyId ?? user.companyId }));
          return { restored: true as const, unverified: false };
        } catch (e: unknown) {
          if ((e as AuthMeError)?.sessionEnded) {
            // FinMatrix refused the token refresh: the session is over. (The
            // axios client has cleared it already.) Anything else, a captive
            // portal's page or a proxy's 401 included, keeps the session.
            await clearTokens();
            dispatch(signOut());
            return { restored: false as const, unverified: false };
          }
          return { restored: false as const, unverified: true };
        }
      },
      {
        pending: state => {
          state.status = 'loading';
        },
        fulfilled: (state, action) => {
          state.status = 'idle';
          state.isAppReady = true;
          state.sessionUnverified = action.payload.unverified;
        },
        rejected: state => {
          state.status = 'idle';
          state.isAppReady = true;
        },
      },
    ),
  }),

  // Belt-and-braces for the stuck-spinner class of bug: signing out must never
  // make the shell "not ready". store.ts already preserves this slice through
  // the sign-out wipe; this guarantees the invariant even if that changes.
  extraReducers: builder => {
    builder.addCase(signOut, state => {
      state.isAppReady = true;
      state.status = 'idle';
      state.error = '';
      state.sessionUnverified = false;
    });
  },

  selectors: {
    selectAppStatus: state => state.status,
    selectAppError: state => state.error,
    selectIsAppReady: state => state.isAppReady,
    selectSessionUnverified: state => state.sessionUnverified,
  },
});

export const {
  setAppIsReady,
  setAppError,
  clearAppError,
  bootstrapSession,
} = appContainerSlice.actions;

export const {
  selectAppStatus,
  selectAppError,
  selectIsAppReady,
  selectSessionUnverified,
} = appContainerSlice.selectors;
