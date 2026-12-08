// A session opened unverified while ONLINE (/auth/me slow, a 5xx, a 429) was
// only ever checked again on a reconnect, which never comes while online.
jest.mock('../../services/connectivity', () => ({ getConnection: jest.fn(() => 'online') }));

import React from 'react';
import { AppState } from 'react-native';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { getConnection } from '../../services/connectivity';
import { SESSION_RECHECK_MS, useSessionRecheck } from '../useSessionRecheck';

const connection = getConnection as jest.Mock;
const addListener = AppState.addEventListener as jest.Mock;

const Probe = ({ unverified, recheck }: { unverified: boolean; recheck: () => Promise<unknown> }): null => {
  useSessionRecheck(unverified, recheck);
  return null;
};

let tree: ReactTestRenderer;
const mount = (unverified: boolean, recheck: jest.Mock) =>
  act(() => {
    tree = renderer.create(<Probe unverified={unverified} recheck={recheck} />);
  });
/** The handler the hook gave AppState.addEventListener most recently. */
const foreground = () =>
  act(() => {
    addListener.mock.calls.at(-1)[1]('active');
  });

beforeEach(() => {
  jest.useFakeTimers();
  addListener.mockClear();
  connection.mockReturnValue('online');
  (AppState as any).currentState = 'active';
});
afterEach(() => {
  act(() => tree?.unmount());
  jest.useRealTimers();
});

describe('useSessionRecheck', () => {
  it('checks an unverified session again every minute while online', () => {
    const recheck = jest.fn(() => Promise.resolve());
    mount(true, recheck);
    expect(recheck).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(SESSION_RECHECK_MS));
    expect(recheck).toHaveBeenCalledTimes(1);
  });

  it('checks again when the app comes back to the foreground', () => {
    const recheck = jest.fn(() => Promise.resolve());
    mount(true, recheck);
    foreground();
    expect(recheck).toHaveBeenCalledTimes(1);
  });

  it('does nothing for a verified session', () => {
    const recheck = jest.fn(() => Promise.resolve());
    mount(false, recheck);
    act(() => jest.advanceTimersByTime(SESSION_RECHECK_MS * 3));
    expect(recheck).not.toHaveBeenCalled();
    expect(addListener).not.toHaveBeenCalled();
  });

  it('leaves it to the reconnect while offline, and waits while in the background', () => {
    const recheck = jest.fn(() => Promise.resolve());
    mount(true, recheck);
    connection.mockReturnValue('offline');
    act(() => jest.advanceTimersByTime(SESSION_RECHECK_MS));
    connection.mockReturnValue('online');
    (AppState as any).currentState = 'background';
    act(() => jest.advanceTimersByTime(SESSION_RECHECK_MS));
    expect(recheck).not.toHaveBeenCalled();
  });

  it('runs one check at a time', () => {
    let finish!: () => void;
    const recheck = jest.fn(() => new Promise<void>(resolve => (finish = resolve)));
    mount(true, recheck);
    act(() => jest.advanceTimersByTime(SESSION_RECHECK_MS));
    foreground();
    act(() => jest.advanceTimersByTime(SESSION_RECHECK_MS));
    expect(recheck).toHaveBeenCalledTimes(1);
    finish();
  });

  it('stops once the session is verified', () => {
    const recheck = jest.fn(() => Promise.resolve());
    mount(true, recheck);
    act(() => tree.update(<Probe unverified={false} recheck={recheck} />));
    act(() => jest.advanceTimersByTime(SESSION_RECHECK_MS * 3));
    expect(recheck).not.toHaveBeenCalled();
  });
});
