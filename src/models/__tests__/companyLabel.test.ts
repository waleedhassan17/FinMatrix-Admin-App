import {
  asSentence,
  labelConfirmText,
  labelOf,
  planAsked,
  startsIn,
} from '../companyLabel';

describe('company labels', () => {
  it('reads the server label, and falls back to the demo flag for an older server', () => {
    expect(labelOf({ accountLabel: 'real' })).toBe('real');
    expect(labelOf({ accountLabel: 'tester', isDemo: false })).toBe('tester');
    expect(labelOf({ isDemo: true })).toBe('tester');
    expect(labelOf({ isDemo: false })).toBe('unreviewed');
    expect(labelOf({ accountLabel: 'nonsense' })).toBe('unreviewed');
  });

  it('says what a bulk mark does before it runs', () => {
    expect(labelConfirmText('real', 1).title).toBe('Mark 1 company as real business?');
    expect(labelConfirmText('tester', 3).title).toBe('Mark 3 companies as testers?');
    expect(labelConfirmText('unreviewed', 2).title).toBe('Clear the label on 2 companies?');
    expect(labelConfirmText('tester', 3).message).toMatch(/Nothing is deleted now/);
  });
});

describe('application wording', () => {
  it('reads an unsure plan as "Not sure yet"', () => {
    expect(planAsked('unsure', 'Not sure — FinMatrix will contact me')).toBe('Not sure yet');
    expect(planAsked(null, 'Not sure — FinMatrix will contact me')).toBe('Not sure yet');
    expect(planAsked('warehouse_scale_1yr', 'Warehouse Scale — 1 year')).toBe('Warehouse Scale — 1 year');
    expect(planAsked(null, null)).toBeNull();
  });

  it('starts a server reason with a capital', () => {
    expect(asSentence('the phone number belongs to a suspended user')).toBe('The phone number belongs to a suspended user');
    expect(asSentence(null)).toBeNull();
  });

  it('says when a trial in its window starts', () => {
    const now = Date.parse('2026-12-25T10:00:00.000Z');
    expect(startsIn('2026-12-25T10:12:00.000Z', now)).toBe('in 12 min');
    expect(startsIn('2026-12-25T10:00:30.000Z', now)).toBe('in under a minute');
    expect(startsIn('2026-12-25T09:59:00.000Z', now)).toBe('any moment now');
  });
});
