// ═══════════════════════════════════════════════════════
// FinMatrix Admin — deciding an application from a phone
// ═══════════════════════════════════════════════════════
// The screen decides through the decision the server names: a sign-up on the
// company (approveCompany / rejectCompany), an activation on its submission
// (approveSubmission / rejectSubmission). A decided application offers no
// decision at all.

jest.setTimeout(30000);

jest.mock('@expo/vector-icons', () => ({ Feather: 'Feather' }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: 'SafeAreaView',
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../../../components/admin/AdminUI', () => ({
  AdminScreenHeader: 'AdminScreenHeader',
  AdminErrorState: 'AdminErrorState',
  FilterChip: 'FilterChip',
  StatusPill: 'StatusPill',
}));
jest.mock('../../../../components/admin/CompanyLabel', () => ({
  CompanyLabelControl: 'CompanyLabelControl',
  LabelPill: 'LabelPill',
}));
jest.mock('../../../../components/PlanTermsSheet', () => 'PlanTermsSheet');
jest.mock('../../../../utils/alert', () => ({ Alert: { alert: jest.fn() } }));
jest.mock('../../../../networks/launch/applicationsNetwork', () => ({ getApplication: jest.fn() }));
jest.mock('../../../../networks/launch/launchNetwork', () => ({
  approveCompany: jest.fn().mockResolvedValue({}),
  approveSubmission: jest.fn().mockResolvedValue({}),
  rejectCompany: jest.fn().mockResolvedValue({}),
  rejectSubmission: jest.fn().mockResolvedValue({}),
}));

import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

/** Mocked components render as host strings, which the node's type field doesn't admit. */
const isHost = (n: ReactTestInstance, name: string) => (n.type as unknown) === name;

import ApplicationDetailScreen from '../ApplicationDetailScreen';
import { getApplication, type ApplicationDetail } from '../../../../networks/launch/applicationsNetwork';
import {
  approveCompany,
  approveSubmission,
  rejectCompany,
  rejectSubmission,
} from '../../../../networks/launch/launchNetwork';

const detail = (
  decision: ApplicationDetail['decision'],
  status: ApplicationDetail['application']['status'] = 'submitted',
): ApplicationDetail => ({
  application: {
    id: 'a1',
    path: decision?.kind === 'submission' ? 'activation' : 'signup',
    stageLabel: 'At sign-up',
    status,
    requestedPlan: 'unsure',
    requestedPlanLabel: 'Not sure — FinMatrix will contact me',
    note: 'We run three shops.',
    detailsGiven: true,
    contact: { name: 'Bilal', role: 'Owner', phone: '+923001234567', email: 'bilal@example.com', time: null },
    sections: [
      { key: 'contact', title: 'Contact', lines: [{ label: 'Name', value: 'Bilal' }] },
      { key: 'business', title: 'Business', lines: [{ label: 'Tax number', value: null }] },
    ],
    createdAt: '2026-12-24T05:00:00.000Z',
    decidedAt: status === 'submitted' ? null : '2026-12-24T09:00:00.000Z',
    decisionNote: status === 'submitted' ? null : 'Warehouse Scale until 24 Dec 2027.',
  },
  company: {
    id: 'c1',
    name: 'Lahore Mart',
    createdAt: '2026-12-20T05:00:00.000Z',
    suspended: false,
    isDemo: false,
    accountLabel: 'unreviewed',
    owner: { name: 'Bilal', email: 'bilal@example.com', phone: '+923001234567', emailVerified: true },
  },
  evidence: {
    daysSinceSignup: 4,
    trial: null,
    plan: null,
    lastActiveAt: null,
    activeDaysLast30: 0,
    activeMinutesLast30: 0,
    members: 1,
    invoices: 0,
    customers: 0,
    items: 0,
    fromDemo: false,
  },
  trialEligibility: { eligible: true, message: null },
  decision,
  history: [],
});

const texts = (root: ReactTestInstance) =>
  root
    .findAll(n => isHost(n, 'Text'))
    .map(n => [n.props.children].flat().join(''))
    .join('|');

const pressText = (root: ReactTestInstance, label: string) =>
  act(() =>
    root
      .find(n => typeof n.props.onPress === 'function' && n.findAll(t => isHost(t, 'Text') && [t.props.children].flat().join('') === label).length > 0)
      .props.onPress(),
  );

async function mount() {
  let tree!: renderer.ReactTestRenderer;
  const navigation = { goBack: jest.fn(), push: jest.fn(), getParent: () => ({ navigate: jest.fn() }) };
  act(() => {
    tree = renderer.create(
      <ApplicationDetailScreen
        navigation={navigation as never}
        route={{ key: 'k', name: 'ApplicationDetail', params: { id: 'a1' } } as never}
      />,
    );
  });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  return tree.root;
}

beforeEach(() => jest.clearAllMocks());

describe('application detail', () => {
  it('shows the answers, a blank one as "Not given", and the plan in plain words', async () => {
    (getApplication as jest.Mock).mockResolvedValue(detail({ kind: 'company', id: 'c1' }));
    const root = await mount();
    const t = texts(root);
    expect(t).toContain('Not given');
    expect(t).toContain('Plan asked for: Not sure yet');
    expect(t).toContain('We run three shops.');
  });

  it('approves a sign-up on the company, with the trial allowed when eligible', async () => {
    (getApplication as jest.Mock).mockResolvedValue(detail({ kind: 'company', id: 'c1' }));
    const root = await mount();
    pressText(root, 'Approve');
    const sheet = root.find(n => isHost(n, 'PlanTermsSheet'));
    expect(sheet.props.allowTrial).toBe(true);
    await act(async () => {
      sheet.props.onConfirm({ plan: 'warehouse_scale_1yr', endDate: '2027-12-24' });
      await Promise.resolve();
    });
    expect(approveCompany).toHaveBeenCalledWith('c1', { plan: 'warehouse_scale_1yr', endDate: '2027-12-24' });
    expect(approveSubmission).not.toHaveBeenCalled();
  });

  it('approves an activation on its submission, never as a trial', async () => {
    (getApplication as jest.Mock).mockResolvedValue(detail({ kind: 'submission', id: 's1' }));
    const root = await mount();
    pressText(root, 'Approve');
    const sheet = root.find(n => isHost(n, 'PlanTermsSheet'));
    expect(sheet.props.allowTrial).toBe(false);
    await act(async () => {
      sheet.props.onConfirm({ plan: 'warehouse_scale_1yr' });
      await Promise.resolve();
    });
    expect(approveSubmission).toHaveBeenCalledWith('s1', { plan: 'warehouse_scale_1yr' });
  });

  it('rejects with a reason through the named decision', async () => {
    (getApplication as jest.Mock).mockResolvedValue(detail({ kind: 'submission', id: 's1' }));
    const root = await mount();
    pressText(root, 'Reject');
    const chip = root.find(n => isHost(n, 'FilterChip') && n.props.label === 'Duplicate registration');
    act(() => chip.props.onPress());
    const buttons = root.findAll(
      n => typeof n.props.onPress === 'function' && n.findAll(t => isHost(t, 'Text') && t.props.children === 'Reject').length > 0,
    );
    await act(async () => {
      buttons[buttons.length - 1].props.onPress();
      await Promise.resolve();
    });
    expect(rejectSubmission).toHaveBeenCalledWith('s1', 'Duplicate registration');
    expect(rejectCompany).not.toHaveBeenCalled();
  });

  it('a decided application offers no decision', async () => {
    (getApplication as jest.Mock).mockResolvedValue(detail(null, 'approved'));
    const root = await mount();
    const t = texts(root);
    expect(t).toContain('Warehouse Scale until 24 Dec 2027.');
    expect(t.split('|')).not.toContain('Approve');
  });
});
