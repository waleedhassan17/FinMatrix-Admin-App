jest.mock('@expo/vector-icons', () => ({ Feather: 'Feather' }));
jest.mock('../../../../utils/alert', () => ({ Alert: { alert: jest.fn() } }));
jest.mock('../../../../components/admin/AdminUI', () => ({
  AdminInlineError: 'AdminInlineError',
  StatusPill: 'StatusPill',
}));
jest.mock('../../../../networks/einvoicing/einvoicingAdminNetwork', () => ({
  getEinvSummaryAPI: jest.fn(),
  listEinvDocumentsAPI: jest.fn(),
  retryEinvDocumentAPI: jest.fn(),
}));

import React from 'react';
import { Text, TouchableOpacity } from 'react-native';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';

import { EinvoicingSection } from '../EinvoicingSection';
import { Alert } from '../../../../utils/alert';
import * as net from '../../../../networks/einvoicing/einvoicingAdminNetwork';
import type { EinvSummary } from '../../../../models/einvoicingModel';
import type { CompanyDetail } from '../../../../models/superAdminModel';
import {
  einvDocumentsResponseSerializer,
  einvSummaryResponseSerializer,
} from '../../../../serializers/einvoicingSerializer';

// The first render compiles react-native's Modal: slow on a cold cache (CI).
jest.setTimeout(30_000);

const api = net as jest.Mocked<typeof net>;
const alert = Alert.alert as jest.Mock;

const company = (over: Partial<CompanyDetail> = {}): CompanyDetail =>
  ({ id: 'c1', name: 'Lahore Mart', country: null, einvoicingEnabled: false, homeCurrency: 'PKR', ...over }) as CompanyDetail;

const summary = (over: Partial<EinvSummary> = {}): EinvSummary => ({
  enabled: true, effective: true, profileConnected: true, country: 'PK', homeCurrency: 'PKR',
  availableCountries: ['PK', 'SA'], statuses: { accepted: 4 }, waiting: { count: 0, oldestSince: null },
  notInBooks: 0, fbrConnection: null, devices: [], ...over,
});

const texts = (tree: ReactTestRenderer) => tree.root.findAllByType(Text).map(t => [t.props.children].flat(3).join(''));
const button = (tree: ReactTestRenderer, label: string) =>
  tree.root.findAllByType(TouchableOpacity).find(b => b.findAllByType(Text).some(t => [t.props.children].flat(3).join('') === label));

const mount = async (c: CompanyDetail, onChange = jest.fn(async () => {})) => {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<EinvoicingSection company={c} onChange={onChange} />);
  });
  return { tree, onChange };
};

beforeEach(() => {
  jest.clearAllMocks();
  api.getEinvSummaryAPI.mockResolvedValue(summary());
  api.listEinvDocumentsAPI.mockResolvedValue({ rows: [], total: 0 });
});

it('shows nothing on a server without e-invoicing', async () => {
  const { tree } = await mount(company({ einvoicingEnabled: null }));
  expect(tree.toJSON()).toBeNull();
  expect(api.getEinvSummaryAPI).not.toHaveBeenCalled();
});

it('switches it on with its country, sending only what changed', async () => {
  api.getEinvSummaryAPI.mockResolvedValue(summary({ availableCountries: ['PK'], statuses: {} }));
  const { tree, onChange } = await mount(company());
  await act(async () => button(tree, 'Set up e-invoicing')!.props.onPress());
  expect(texts(tree)).toContain('Send invoices to FBR');
  await act(async () => button(tree, 'Save')!.props.onPress());
  expect(onChange).toHaveBeenCalledWith({ einvCountry: 'PK', eInvoicingEnabled: true });
});

it('refuses a country the company does not keep its books in', async () => {
  api.getEinvSummaryAPI.mockResolvedValue(summary({ availableCountries: ['SA'], statuses: {} }));
  const { tree } = await mount(company());
  await act(async () => button(tree, 'Set up e-invoicing')!.props.onPress());
  expect(texts(tree).join(' ')).toMatch(/books in PKR; Saudi Arabia needs SAR/);
  expect(button(tree, 'Save')!.props.disabled).toBe(true);
});

it('retries what is waiting, and says when the books still refuse a valid one', async () => {
  api.listEinvDocumentsAPI.mockResolvedValue({
    rows: [
      { docType: 'invoice', id: 'i1', number: 'INV-7', customerName: 'Buyer', total: '1180.0000', currency: 'PKR', einvStatus: 'accepted', statusText: 'accepted by FBR', posted: false, messages: ['Only 0 on hand.'] },
      { docType: 'invoice', id: 'i2', number: 'INV-8', customerName: 'Buyer', total: '10', currency: 'PKR', einvStatus: 'uncertain', statusText: 'result unknown: check IRIS', posted: false, messages: [] },
    ],
    total: 2,
  });
  api.retryEinvDocumentAPI.mockResolvedValue({ einvStatus: 'accepted', statusText: 'accepted by FBR', posted: false, message: 'Only 0 on hand.' });
  const { tree } = await mount(company({ country: 'PK', einvoicingEnabled: true }));
  expect(texts(tree)).toContain('Buyer · Rs 1,180.00');
  // The uncertain one is the company's to resolve in IRIS: no button for it.
  expect(button(tree, 'Try again')).toBeUndefined();
  await act(async () => button(tree, 'Post to the books')!.props.onPress());
  expect(api.retryEinvDocumentAPI).toHaveBeenCalledWith('c1', 'invoice', 'i1');
  expect(alert).toHaveBeenCalledWith('Invoice INV-7 is still not in the books', 'Only 0 on hand.');
  expect(api.getEinvSummaryAPI).toHaveBeenCalledTimes(2);
});

it('reads a bare or foreign payload as zeros', () => {
  expect(einvSummaryResponseSerializer({})).toMatchObject({ enabled: false, notInBooks: 0, devices: [], country: null });
  expect(einvSummaryResponseSerializer({ data: { company: { country: 'AE' }, availableCountries: ['PK', 'AE'] } })).toMatchObject({
    country: null,
    availableCountries: ['PK'],
  });
  expect(einvDocumentsResponseSerializer({ success: true, data: [{ id: 'a', messages: [{ message: 'm' }] }], pagination: { total: 41 } })).toMatchObject({
    total: 41,
    rows: [{ id: 'a', docType: 'invoice', messages: ['m'] }],
  });
});
