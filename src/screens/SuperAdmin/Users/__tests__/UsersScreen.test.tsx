// ═══════════════════════════════════════════════════════
// FinMatrix Admin — Users: suspend and reactivate from a phone
// ═══════════════════════════════════════════════════════
// Suspend needs a reason (it is emailed to them), Reactivate confirms first,
// and someone scheduled for deletion shows the date with nothing to tap but
// the admin console, where a deletion is restored.

jest.setTimeout(30000);

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: 'SafeAreaView',
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../../../components/admin/AdminUI', () => ({
  AdminScreenHeader: 'AdminScreenHeader',
  AdminBackButton: 'AdminBackButton',
  AdminErrorState: 'AdminErrorState',
  AdminInlineError: 'AdminInlineError',
  AdminEmptyState: 'AdminEmptyState',
  FilterChip: 'FilterChip',
  StatusPill: 'StatusPill',
}));
jest.mock('../../../../utils/alert', () => ({ Alert: { alert: jest.fn() } }));
jest.mock('../../../../networks/launch/usersNetwork', () => ({
  searchUsers: jest.fn(),
  suspendUser: jest.fn(),
  reactivateUser: jest.fn(),
}));

import React from 'react';
import { Linking } from 'react-native';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

import UsersScreen from '../UsersScreen';
import { reactivateUser, searchUsers, suspendUser, type AdminUser } from '../../../../networks/launch/usersNetwork';
import { Alert } from '../../../../utils/alert';

/** Mocked components render as host strings, which the node's type field doesn't admit. */
const isHost = (n: ReactTestInstance, name: string) => (n.type as unknown) === name;

const flush = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

const byLabel = (root: ReactTestInstance, label: string) =>
  root.find(n => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function');
const hasLabel = (root: ReactTestInstance, label: string) =>
  root.findAll(n => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function').length > 0;

const texts = (root: ReactTestInstance) =>
  root
    .findAll(n => isHost(n, 'Text'))
    .map(n => [n.props.children].flat().join(''))
    .join('|');

const user = (over: Partial<AdminUser>): AdminUser => ({
  id: 'u1',
  email: 'bilal@example.com',
  username: null,
  displayName: 'Bilal',
  phone: null,
  role: 'delivery',
  isActive: true,
  isEmailVerified: true,
  suspendedAt: null,
  suspensionReason: null,
  createdAt: '2026-10-01T00:00:00.000Z',
  memberships: [{ companyId: 'c1', companyName: 'Lahore Mart', role: 'delivery' }],
  deletion: null,
  ...over,
});

// Unmounted after each test, so a screen's search timer cannot outlive it.
let mounted: renderer.ReactTestRenderer | null = null;

async function render() {
  act(() => {
    mounted = renderer.create(<UsersScreen />);
  });
  await flush();
  return mounted!.root;
}

async function mount(items: AdminUser[]) {
  (searchUsers as jest.Mock).mockResolvedValue({ items, pagination: { page: 1, limit: 25, total: items.length, pages: 1 } });
  return render();
}

beforeEach(() => {
  jest.clearAllMocks();
  (suspendUser as jest.Mock).mockResolvedValue({});
  (reactivateUser as jest.Mock).mockResolvedValue({});
});

afterEach(() => {
  act(() => mounted?.unmount());
  mounted = null;
  jest.restoreAllMocks();
});

describe('Users', () => {
  it('lists people with their companies and state', async () => {
    const root = await mount([user({})]);
    expect(texts(root)).toContain('Bilal');
    expect(texts(root)).toContain('Lahore Mart (delivery)');
    expect(root.find(n => isHost(n, 'StatusPill')).props.label).toBe('Active');
  });

  it('Suspend needs a reason, then suspends with it', async () => {
    const root = await mount([user({})]);
    act(() => byLabel(root, 'Suspend Bilal').props.onPress());
    const confirm = byLabel(root, 'Confirm suspend');
    expect(confirm.props.disabled).toBe(true);

    const chip = root.find(n => isHost(n, 'FilterChip') && n.props.label === 'Left the company');
    act(() => chip.props.onPress());
    expect(byLabel(root, 'Confirm suspend').props.disabled).toBe(false);
    await act(async () => {
      await byLabel(root, 'Confirm suspend').props.onPress();
    });

    expect(suspendUser).toHaveBeenCalledWith('u1', 'Left the company');
    expect((Alert.alert as jest.Mock).mock.calls[0][0]).toBe('User suspended');
    // The list is read again, so the row shows the new state.
    expect(searchUsers).toHaveBeenCalledTimes(2);
  });

  it('a suspended person shows why, and Reactivate confirms first', async () => {
    const root = await mount([user({ suspendedAt: '2026-12-20T00:00:00.000Z', suspensionReason: 'Chargeback' })]);
    expect(root.find(n => isHost(n, 'StatusPill')).props.label).toBe('Suspended');
    expect(texts(root)).toContain('Suspended 20 Dec 2026: Chargeback');
    expect(hasLabel(root, 'Suspend Bilal')).toBe(false);

    act(() => byLabel(root, 'Reactivate Bilal').props.onPress());
    const [title, , buttons] = (Alert.alert as jest.Mock).mock.calls[0];
    expect(title).toBe('Reactivate Bilal?');
    expect(reactivateUser).not.toHaveBeenCalled();
    await act(async () => {
      await buttons[1].onPress();
    });
    expect(reactivateUser).toHaveBeenCalledWith('u1');
  });

  it('someone scheduled for deletion shows the date and only the admin console', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    const root = await mount([
      user({
        suspendedAt: '2026-12-25T10:00:00.000Z',
        deletion: {
          id: 'd1',
          status: 'scheduled',
          purgeAfter: '2027-01-24T10:00:00.000Z',
          reason: 'Left',
          requestedAt: '2026-12-25T10:00:00.000Z',
          error: null,
        },
      }),
    ]);
    expect(root.find(n => isHost(n, 'StatusPill')).props.label).toBe('Deleting 24 Jan 2027');
    expect(texts(root)).toContain('scheduled for deletion on 24 Jan 2027');
    expect(hasLabel(root, 'Reactivate Bilal')).toBe(false);
    expect(hasLabel(root, 'Suspend Bilal')).toBe(false);

    const link = root.find(n => typeof n.props.onPress === 'function' && texts(n) === 'Open in admin console');
    act(() => {
      link.props.onPress();
    });
    expect(openURL.mock.calls[0][0]).toContain('/users?q=bilal%40example.com');
  });

  it('offers nothing on a super admin', async () => {
    const root = await mount([user({ role: 'super_admin' })]);
    expect(hasLabel(root, 'Suspend Bilal')).toBe(false);
  });

  it('a failed load says so instead of "No users found"', async () => {
    (searchUsers as jest.Mock).mockRejectedValue(new Error('FinMatrix is not answering'));
    const root = await render();
    const state = root.find(n => isHost(n, 'AdminErrorState'));
    expect(state.props.message).toBe('FinMatrix is not answering');
  });
});
