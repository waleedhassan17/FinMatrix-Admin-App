// ═══════════════════════════════════════════════════════
// FinMatrix Admin — Signed-in devices: the list's state
// ═══════════════════════════════════════════════════════
// Pure, for Settings → Signed-in devices. Signing a device out takes its row
// off at once; a failure puts it back where it was. A load while a sign-out
// is in flight does not bring the row back.

import type { SignedInDevice } from '../../../models/sessionModel';

export interface DevicesState {
  items: SignedInDevice[];
  /** `unavailable`: the server predates the list (404); the section hides. */
  status: 'loading' | 'ready' | 'failed' | 'unavailable';
  error: string;
  /** Rows taken off while their sign-out runs, and where they were. */
  removed: Record<string, { row: SignedInDevice; index: number }>;
  signingOutOthers: boolean;
}

export const initialDevicesState: DevicesState = {
  items: [],
  status: 'loading',
  error: '',
  removed: {},
  signingOutOthers: false,
};

export type DevicesAction =
  | { type: 'loaded'; items: SignedInDevice[] }
  | { type: 'failed'; error: string; unavailable?: boolean }
  | { type: 'signOutStart'; id: string }
  | { type: 'signOutDone'; id: string }
  | { type: 'signOutFailed'; id: string }
  | { type: 'othersStart' }
  | { type: 'othersDone' }
  | { type: 'othersFailed' };

export function devicesReducer(state: DevicesState, action: DevicesAction): DevicesState {
  switch (action.type) {
    case 'loaded':
      return {
        ...state,
        status: 'ready',
        error: '',
        items: action.items.filter(s => !state.removed[s.id]),
      };
    case 'failed':
      // A list already shown stays; a failed reload is not worth losing it.
      if (state.status === 'ready' && !action.unavailable) return state;
      return { ...state, status: action.unavailable ? 'unavailable' : 'failed', error: action.error };
    case 'signOutStart': {
      const index = state.items.findIndex(s => s.id === action.id);
      if (index < 0) return state;
      return {
        ...state,
        items: state.items.filter(s => s.id !== action.id),
        removed: { ...state.removed, [action.id]: { row: state.items[index], index } },
      };
    }
    case 'signOutDone': {
      const removed = { ...state.removed };
      delete removed[action.id];
      return { ...state, removed };
    }
    case 'signOutFailed': {
      const { [action.id]: taken, ...removed } = state.removed;
      if (!taken || state.items.some(s => s.id === action.id)) return { ...state, removed };
      const items = [...state.items];
      items.splice(Math.min(taken.index, items.length), 0, taken.row);
      return { ...state, items, removed };
    }
    case 'othersStart':
      return { ...state, signingOutOthers: true };
    case 'othersDone':
      return { ...state, signingOutOthers: false, items: state.items.filter(s => s.current) };
    case 'othersFailed':
      return { ...state, signingOutOthers: false };
    default:
      return state;
  }
}
