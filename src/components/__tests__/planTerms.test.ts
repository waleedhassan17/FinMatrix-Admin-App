// Approving from the app sends a plan with an end date, or a trial — never a
// bare approval (the server refuses that since launch).

// The sheet shows a failed plans load with AdminInlineError, which draws an icon.
jest.mock('@expo/vector-icons', () => ({ Feather: 'Feather' }));
jest.mock('../../networks/launch/launchNetwork', () => ({ getOfferedPlans: jest.fn(async (): Promise<unknown[]> => []) }));
jest.mock('../../networks/network/apiHelpers', () => ({ api: {}, extractErrorMessage: (e: Error) => e.message }));

import { termsFor, TERM_PRESETS } from '../PlanTermsSheet';
import { addMonths, consoleLink, pktDate, waLink } from '../../utils/consoleUrl';

describe('termsFor', () => {
  const today = '2026-11-26';
  it('a trial needs nothing else', () => {
    expect(termsFor({ asTrial: true, plan: '', months: 0 }, today)).toEqual({ asTrial: true });
  });
  it('a plan runs from today for the chosen term', () => {
    expect(termsFor({ asTrial: false, plan: 'warehouse_scale_1yr', months: 12 }, today)).toEqual({
      plan: 'warehouse_scale_1yr',
      startDate: '2026-11-26',
      endDate: '2027-11-26',
    });
    expect(termsFor({ asTrial: false, plan: 'warehouse_growth_6mo', months: 6 }, today)?.endDate).toBe('2027-05-26');
  });
  it('nothing to send without a real plan', () => {
    expect(termsFor({ asTrial: false, plan: '', months: 12 }, today)).toBeNull();
    expect(termsFor({ asTrial: false, plan: 'free', months: 12 }, today)).toBeNull();
  });
  it('offers the usual terms', () => {
    expect(TERM_PRESETS.map(t => t.months)).toEqual([1, 3, 6, 12]);
  });
});

describe('helpers', () => {
  it('month arithmetic clamps to the month end', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
  });
  it('today is the Karachi day', () => {
    expect(pktDate(new Date('2026-11-26T19:30:00.000Z'))).toBe('2026-11-27');
  });
  it('links', () => {
    expect(waLink('+92 300-1234567')).toBe('https://wa.me/923001234567');
    expect(consoleLink('/companies/c1')).toMatch(/\/companies\/c1$/);
  });
});
