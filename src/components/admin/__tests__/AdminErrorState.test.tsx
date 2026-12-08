// A screen that failed to load because of the connection said "Something
// went wrong" in red over the raw message. It now says "You're offline" or
// "Can't reach FinMatrix", and reloads by itself when the connection returns.
jest.mock('@expo/vector-icons', () => ({ Feather: 'Feather' }));
const conn = { value: 'online' as string, reconnect: [] as (() => void)[] };
jest.mock('../../../hooks/useConnection', () => ({
  useConnection: () => conn.value,
  useOnReconnect: (fn: () => void) => {
    conn.reconnect.push(fn);
  },
}));
jest.mock('../../../services/connectivity', () => ({
  ...jest.requireActual('../../../services/connectivity'),
  retryNow: jest.fn(async () => true),
}));

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Text } from 'react-native';
import { AdminErrorState, AdminInlineError } from '../AdminUI';
import { OFFLINE_MESSAGE, UNREACHABLE_MESSAGE } from '../../../networks/network/networkErrors';

const texts = (tree: renderer.ReactTestRenderer) =>
  tree.root.findAllByType(Text).map(t => [].concat(t.props.children).join(''));

beforeEach(() => {
  conn.value = 'online';
  conn.reconnect = [];
});

describe('AdminErrorState', () => {
  it('offline: "You\'re offline", not "Something went wrong"', () => {
    conn.value = 'offline';
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<AdminErrorState title="Could not load companies" message={OFFLINE_MESSAGE} onRetry={jest.fn()} />);
    });
    expect(texts(tree)).toContain("You're offline");
    expect(texts(tree)).not.toContain('Could not load companies');
  });

  it("FinMatrix not answering: \"Can't reach FinMatrix\"", () => {
    conn.value = 'unreachable';
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<AdminErrorState message={UNREACHABLE_MESSAGE} onRetry={jest.fn()} />);
    });
    expect(texts(tree)).toContain("Can't reach FinMatrix");
  });

  it('one call unanswered while FinMatrix answers: its own message, no promise to reload', () => {
    // The probe found FinMatrix answering, so no reconnect is coming.
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<AdminErrorState title="Could not load companies" message={UNREACHABLE_MESSAGE} onRetry={jest.fn()} />);
    });
    expect(texts(tree)).toEqual(expect.arrayContaining(['Could not load companies', UNREACHABLE_MESSAGE]));
    expect(texts(tree).join(' ')).not.toMatch(/by itself/);
  });

  it('reloads by itself when the connection returns', () => {
    const onRetry = jest.fn();
    act(() => {
      renderer.create(<AdminErrorState message={OFFLINE_MESSAGE} onRetry={onRetry} />);
    });
    act(() => conn.reconnect.forEach(fn => fn()));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("any other failure keeps the screen's own words", () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<AdminErrorState title="Could not load companies" message="Internal server error." />);
    });
    expect(texts(tree)).toEqual(expect.arrayContaining(['Could not load companies', 'Internal server error.']));
  });
});

describe('AdminInlineError', () => {
  it('a section offline says it loads by itself', () => {
    conn.value = 'offline';
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<AdminInlineError message={OFFLINE_MESSAGE} onRetry={jest.fn()} />);
    });
    expect(texts(tree).join(' ')).toMatch(/You're offline. This loads by itself/);
  });
});
