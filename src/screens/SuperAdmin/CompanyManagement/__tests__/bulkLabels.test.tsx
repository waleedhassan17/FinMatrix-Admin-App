// ═══════════════════════════════════════════════════════
// FinMatrix Admin — marking companies in bulk
// ═══════════════════════════════════════════════════════
// Select mode ticks companies; the bar at the bottom offers only the labels
// the selection can still move to, confirms, then sends one request and shows
// the new label on the rows at once.

jest.setTimeout(30000);

jest.mock('@expo/vector-icons', () => ({ Feather: 'Feather' }));
jest.mock('expo-linear-gradient', () => ({ LinearGradient: 'LinearGradient' }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: 'SafeAreaView',
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../../../components/admin/AdminUI', () => ({
  // Renders its right-hand slot, where Select lives.
  AdminScreenHeader: (p: { right?: unknown }) => p.right ?? null,
  AdminErrorState: 'AdminErrorState',
  AdminInlineError: 'AdminInlineError',
  AdminEmptyState: 'AdminEmptyState',
  FilterChip: 'FilterChip',
  StatusPill: 'StatusPill',
}));
jest.mock('../../../../utils/alert', () => ({ Alert: { alert: jest.fn() } }));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }),
  useRoute: () => ({ params: {} }),
}));
jest.mock('../../../../networks/billing/superAdminNetwork', () => ({
  getSuperAdminStatsAPI: jest.fn().mockResolvedValue({ data: {} }),
  getAllCompaniesAPI: jest.fn(),
  getCompanyDetailAPI: jest.fn(),
  updateCompanyStatusAPI: jest.fn(),
}));
jest.mock('../../../../networks/launch/applicationsNetwork', () => ({
  setCompanyLabels: jest.fn(),
}));

import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

/** Mocked components render as host strings, which the node's type field doesn't admit. */
const isHost = (n: ReactTestInstance, name: string) => (n.type as unknown) === name;

import CompanyManagementScreen from '../CompanyManagementScreen';
import { superAdminSlice } from '../../superAdminSlice';
import { getAllCompaniesAPI } from '../../../../networks/billing/superAdminNetwork';
import { setCompanyLabels } from '../../../../networks/launch/applicationsNetwork';
import { Alert } from '../../../../utils/alert';

const rows = [
  { id: 'c1', name: 'Karachi Traders', status: 'active', accountLabel: 'unreviewed', createdAt: '2026-09-01T00:00:00.000Z' },
  { id: 'c2', name: 'Multan Foods', status: 'active', accountLabel: 'tester', isDemo: true, createdAt: '2026-09-02T00:00:00.000Z' },
];

const flush = () => act(async () => {
  await Promise.resolve();
  await Promise.resolve();
});

const byLabel = (root: ReactTestInstance, label: string) =>
  root.find(n => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function');

// Each Text's children joined (so "1 selected" reads as one), Texts split by '|'.
const texts = (root: ReactTestInstance) =>
  root
    .findAll(n => isHost(n, 'Text'))
    .map(n => [n.props.children].flat().join(''))
    .join('|');

// Unmounted after each test, so the list cannot update after the test ends.
let mounted: renderer.ReactTestRenderer | null = null;
afterEach(() => {
  act(() => mounted?.unmount());
  mounted = null;
});

async function mount() {
  const store = configureStore({ reducer: { superAdmin: superAdminSlice.reducer } });
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(
      <Provider store={store}>
        <CompanyManagementScreen />
      </Provider>,
    );
  });
  mounted = tree;
  await flush();
  return { store, root: tree.root };
}

describe('bulk labels', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getAllCompaniesAPI as jest.Mock).mockResolvedValue({ data: { data: rows, pagination: { total: 2, pages: 1 } } });
    (setCompanyLabels as jest.Mock).mockResolvedValue({ label: 'real', labelText: 'Real business', updated: 1, unchanged: 0, missing: [] });
  });

  it('ticks companies in Select mode and marks them after a confirm', async () => {
    const { store, root } = await mount();
    act(() => byLabel(root, 'Select companies').props.onPress());
    act(() => byLabel(root, 'Select Karachi Traders').props.onPress());

    const bar = root.find(n => n.props.testID === 'bulk-bar');
    expect(texts(bar)).toContain('1 selected');
    // A selection with no tester can still become one; it has no label to clear.
    expect(texts(bar)).toContain('Tester');
    expect(texts(bar)).not.toContain('Clear label');

    const real = bar.find(n => typeof n.props.onPress === 'function' && texts(n).includes('Real business'));
    act(() => real.props.onPress());
    const [title, , buttons] = (Alert.alert as jest.Mock).mock.calls[0];
    expect(title).toBe('Mark 1 company as real business?');
    await act(async () => {
      await buttons[1].onPress();
    });

    expect(setCompanyLabels).toHaveBeenCalledWith(['c1'], 'real');
    expect(store.getState().superAdmin.companies.find(c => c.id === 'c1')?.accountLabel).toBe('real');
    // Select mode ends with the work done.
    expect(root.findAll(n => n.props.testID === 'bulk-bar')).toHaveLength(0);
  });

  it('a selection of testers only is not offered "Tester" again', async () => {
    const { root } = await mount();
    act(() => byLabel(root, 'Select companies').props.onPress());
    act(() => byLabel(root, 'Select Multan Foods').props.onPress());
    const bar = root.find(n => n.props.testID === 'bulk-bar');
    expect(texts(bar)).toContain('Real business');
    expect(texts(bar)).toContain('Clear label');
    expect(texts(bar).split('|')).not.toContain('Tester');
  });

  it('the label chips filter on the server', async () => {
    const { root } = await mount();
    const testers = root.find(n => isHost(n, 'FilterChip') && n.props.label === 'Testers');
    act(() => testers.props.onPress());
    await flush();
    const last = (getAllCompaniesAPI as jest.Mock).mock.calls.at(-1);
    expect(last?.[5]).toBe('tester');
  });
});
