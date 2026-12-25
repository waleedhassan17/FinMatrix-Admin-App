// ═══════════════════════════════════════════════════════
// FinMatrix Admin — a company's status, from its page
// ═══════════════════════════════════════════════════════
// Suspend needs a reason (it reaches the owner); a suspended company is
// reactivated as it was; one whose plan ended is put on a plan (the server
// refuses a bare "active" for it); and one scheduled for deletion explains
// itself with nothing to change here, since it is restored in the console.

jest.setTimeout(30000);

jest.mock('@expo/vector-icons', () => ({ Feather: 'Feather' }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: 'SafeAreaView',
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../../../components/admin/AdminUI', () => ({
  AdminScreenHeader: 'AdminScreenHeader',
  AdminErrorState: 'AdminErrorState',
  StatusPill: 'StatusPill',
}));
jest.mock('../../../../components/admin/CompanyLabel', () => ({
  CompanyLabelControl: 'CompanyLabelControl',
  LabelPill: 'LabelPill',
}));
jest.mock('../../../../components/PlanTermsSheet', () => 'PlanTermsSheet');
jest.mock('../../../../utils/alert', () => ({ Alert: { alert: jest.fn() } }));
jest.mock('../../../../networks/billing/superAdminNetwork', () => ({
  getSuperAdminStatsAPI: jest.fn(),
  getAllCompaniesAPI: jest.fn(),
  getCompanyDetailAPI: jest.fn(),
  updateCompanyStatusAPI: jest.fn(),
  updateFeatureOverrideAPI: jest.fn(),
}));
jest.mock('../../../../networks/launch/applicationsNetwork', () => ({
  getCompanyApplications: jest.fn().mockResolvedValue([]),
}));

import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

import CompanyDetailScreen from '../CompanyDetailScreen';
import { superAdminSlice } from '../../superAdminSlice';
import { getCompanyDetailAPI, updateCompanyStatusAPI } from '../../../../networks/billing/superAdminNetwork';
import { Alert } from '../../../../utils/alert';

const isHost = (n: ReactTestInstance, name: string) => (n.type as unknown) === name;

const flush = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });

const texts = (root: ReactTestInstance) =>
  root
    .findAll(n => isHost(n, 'Text'))
    .map(n => [n.props.children].flat().join(''))
    .join('|');

/** The pressable whose text is exactly `label`, or none. */
const buttons = (root: ReactTestInstance, label: string) =>
  root.findAll(n => typeof n.props.onPress === 'function' && texts(n) === label);
const press = async (root: ReactTestInstance, label: string) => {
  const [b] = buttons(root, label);
  if (!b) throw new Error(`No "${label}" button`);
  await act(async () => {
    await b.props.onPress();
  });
};

const base = {
  id: 'c1',
  name: 'Karachi Traders',
  status: 'approved',
  members: [] as unknown[],
  subscriptions: [] as unknown[],
  createdAt: '2026-09-01T00:00:00.000Z',
};

let mounted: renderer.ReactTestRenderer | null = null;

async function mount(company: Record<string, unknown>) {
  (getCompanyDetailAPI as jest.Mock).mockResolvedValue({ data: { ...base, ...company } });
  const store = configureStore({ reducer: { superAdmin: superAdminSlice.reducer } });
  const props = {
    route: { key: 'k', name: 'CompanyDetail', params: { id: 'c1', name: 'Karachi Traders' } },
    navigation: { goBack: jest.fn(), getParent: jest.fn() },
  } as unknown as React.ComponentProps<typeof CompanyDetailScreen>;
  act(() => {
    mounted = renderer.create(
      <Provider store={store}>
        <CompanyDetailScreen {...props} />
      </Provider>,
    );
  });
  await flush();
  return mounted!.root;
}

beforeEach(() => {
  jest.clearAllMocks();
  (updateCompanyStatusAPI as jest.Mock).mockResolvedValue({ data: { id: 'c1', status: 'inactive' } });
});

afterEach(() => {
  act(() => mounted?.unmount());
  mounted = null;
});

describe('company status from its page', () => {
  it('Suspend needs a reason, and sends it', async () => {
    const root = await mount({});
    await press(root, 'Suspend');
    expect(texts(root)).toContain('Suspend Karachi Traders?');
    const [confirm] = buttons(root, 'Suspend').slice(-1);
    expect(confirm.props.disabled).toBe(true);

    await press(root, 'Payment overdue');
    // The sheet's own Suspend, not the button that opened it.
    const sheetSuspend = buttons(root, 'Suspend').slice(-1)[0];
    expect(sheetSuspend.props.disabled).toBe(false);
    await act(async () => {
      await sheetSuspend.props.onPress();
    });
    expect(updateCompanyStatusAPI).toHaveBeenCalledWith('c1', 'inactive', 'Payment overdue', undefined);
  });

  it('a suspended company says why, and Reactivate confirms first', async () => {
    const root = await mount({
      status: 'inactive',
      suspendedAt: '2026-12-20T00:00:00.000Z',
      suspensionReason: 'Chargeback dispute',
    });
    expect(root.find(n => isHost(n, 'StatusPill')).props.label).toBe('Suspended');
    expect(root.findAll(n => n.props.testID === 'suspension-notice').length).toBeGreaterThan(0);
    expect(texts(root)).toContain('Chargeback dispute');
    expect(buttons(root, 'Activate plan')).toHaveLength(0);

    await press(root, 'Reactivate');
    const [title, , choices] = (Alert.alert as jest.Mock).mock.calls[0];
    expect(title).toBe('Reactivate Karachi Traders?');
    expect(updateCompanyStatusAPI).not.toHaveBeenCalled();
    await act(async () => {
      await choices[1].onPress();
    });
    expect(updateCompanyStatusAPI).toHaveBeenCalledWith('c1', 'active', undefined, undefined);
  });

  it('a company whose plan ended is put on a plan, without the trial option', async () => {
    const root = await mount({ status: 'inactive', suspendedAt: null, subscriptionExpiryDate: '2026-11-01T00:00:00.000Z' });
    expect(root.find(n => isHost(n, 'StatusPill')).props.label).toBe('Inactive');
    expect(buttons(root, 'Reactivate')).toHaveLength(0);

    await press(root, 'Activate plan');
    const sheet = root.find(n => isHost(n, 'PlanTermsSheet'));
    expect(sheet.props.visible).toBe(true);
    expect(sheet.props.allowTrial).toBe(false);
    expect(sheet.props.confirmLabel).toBe('Activate plan');
    const terms = { plan: 'warehouse_scale_1yr', startDate: '2026-12-25', endDate: '2027-12-25' };
    await act(async () => {
      await sheet.props.onConfirm(terms);
    });
    expect(updateCompanyStatusAPI).toHaveBeenCalledWith('c1', 'active', undefined, terms);
  });

  it('a company scheduled for deletion explains itself and offers no status change', async () => {
    const root = await mount({
      status: 'inactive',
      suspendedAt: '2026-12-25T10:00:00.000Z',
      deletion: {
        id: 'd1',
        status: 'scheduled',
        purgeAfter: '2027-01-24T10:00:00.000Z',
        reason: 'Owner asked to close',
        requestedAt: '2026-12-25T10:00:00.000Z',
        error: null,
      },
    });
    const pills = root.findAll(n => isHost(n, 'StatusPill')).map(n => n.props.label);
    expect(pills).toContain('Deleting 24 Jan 2027');
    const [notice] = root.findAll(n => n.props.testID === 'deletion-notice');
    expect(texts(notice)).toContain('will be deleted on 24 Jan 2027');
    expect(texts(notice)).toContain('Reason: Owner asked to close');
    for (const label of ['Reactivate', 'Suspend', 'Activate plan']) expect(buttons(root, label)).toHaveLength(0);
    expect(buttons(root, 'Open in admin console').length).toBeGreaterThan(0);
  });
});
