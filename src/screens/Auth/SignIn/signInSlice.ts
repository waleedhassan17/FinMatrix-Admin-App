import type { PayloadAction } from '@reduxjs/toolkit';
import { createAppSlice } from '@store/createAppSlice';
import { authLogin, AuthError } from '@networks/auth/authNetwork';
import type { SignInPayload } from '@networks/auth/authNetwork';
import type { User } from '@/types';

export interface SignInSliceState {
  email: string;
  username: string;
  password: string;
  error: string;
  /** The refusal's code: OFFLINE / UNREACHABLE when FinMatrix never answered. */
  errorCode: string | null;
  status: 'idle' | 'loading' | 'failed';
}

const initialState: SignInSliceState = {
  email: '',
  username: '',
  password: '',
  error: '',
  errorCode: null,
  status: 'idle',
};

export const signInSlice = createAppSlice({
  name: 'signIn',
  initialState,
  reducers: create => ({
    setEmail: create.reducer((state, action: PayloadAction<string>) => {
      state.email = action.payload;
    }),
    setUsername: create.reducer((state, action: PayloadAction<string>) => {
      state.username = action.payload;
    }),
    setPassword: create.reducer((state, action: PayloadAction<string>) => {
      state.password = action.payload;
    }),
    clearSignInError: create.reducer(state => {
      state.error = '';
      state.errorCode = null;
    }),
    resetSignInForm: create.reducer(state => {
      state.email = '';
      state.username = '';
      state.password = '';
      state.error = '';
      state.status = 'idle';
    }),

    submitSignInAsync: create.asyncThunk(
      async (
        { email, password }: { email: string; password: string },
        { rejectWithValue },
      ) => {
        const payload: SignInPayload = { email, password };
        try {
          const result = await authLogin({ signInInfo: payload });
          return result?.data;
        } catch (e: any) {
          // Preserve the structured login-gate info (code + reason) through the
          // thunk; the default error serialization would drop custom fields.
          if (e instanceof AuthError) {
            return rejectWithValue({
              code: e.code,
              message: e.message,
              email: e.email,
              companyStatus: e.companyStatus,
              rejectionReason: e.rejectionReason,
              pendingKind: e.pendingKind,
            });
          }
          return rejectWithValue({ message: e?.message ?? 'Sign in failed' });
        }
      },
      {
        pending: state => {
          state.status = 'loading';
          state.error = '';
          state.errorCode = null;
        },
        fulfilled: (state, _action) => {
          state.status = 'idle';
          state.error = '';
          state.errorCode = null;
        },
        rejected: (state, action) => {
          state.status = 'failed';
          const payload = action.payload as { message?: string; code?: string } | undefined;
          state.error = payload?.message ?? action.error.message ?? 'Sign in failed';
          state.errorCode = payload?.code ?? null;
        },
      },
    ),

  }),

  selectors: {
    selectSignInEmail: state => state.email,
    selectSignInUsername: state => state.username,
    selectSignInPassword: state => state.password,
    selectSignInStatus: state => state.status,
    selectSignInError: state => state.error,
    selectSignInErrorCode: state => state.errorCode,
  },
});

export const {
  setEmail,
  setUsername,
  setPassword,
  clearSignInError,
  resetSignInForm,
  submitSignInAsync,
} = signInSlice.actions;

export const {
  selectSignInEmail,
  selectSignInUsername,
  selectSignInPassword,
  selectSignInStatus,
  selectSignInError,
  selectSignInErrorCode,
} = signInSlice.selectors;
