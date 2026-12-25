import {
  companyStage,
  companyStatusLabel,
  deletionHoldsAccount,
  deletionLabel,
  deletionRunning,
  deletionTone,
  isUnsubmitted,
} from '../companyStatus';

describe('companyStage', () => {
  it.each([
    ['approved', 'active'],
    ['active', 'active'],
    ['inactive', 'inactive'],
    ['suspended', 'inactive'],
    ['rejected', 'rejected'],
    ['pending_approval', 'pending'],
    ['email_verified', 'pending'],
  ])('%s → %s', (status, stage) => {
    expect(companyStage(status)).toBe(stage);
  });
});

describe('companyStatusLabel', () => {
  it('names a never-submitted company for what it is', () => {
    expect(isUnsubmitted('email_verified')).toBe(true);
    expect(companyStatusLabel('email_verified')).toBe('Not submitted');
  });

  it('says what an administrator did, not the database word', () => {
    expect(companyStatusLabel('suspended')).toBe('Deactivated');
    expect(companyStatusLabel('pending_approval')).toBe('Awaiting approval');
    expect(companyStatusLabel('approved')).toBe('Active');
  });

  it('given the row, tells a suspension from a plan that ended', () => {
    expect(companyStatusLabel('inactive', { suspendedAt: '2026-12-20T00:00:00.000Z' })).toBe('Suspended');
    expect(companyStatusLabel('inactive', { suspendedAt: null })).toBe('Inactive');
    expect(companyStatusLabel('approved', { suspendedAt: null })).toBe('Active');
  });
});

describe('deletion', () => {
  const at = (status: string) => ({ status, purgeAfter: '2027-01-24T10:00:00.000Z' });

  it('a waiting, running or failed deletion holds the account; a finished or cancelled one does not', () => {
    for (const s of ['scheduled', 'pending', 'backing_up', 'deleting', 'failed']) expect(deletionHoldsAccount(at(s))).toBe(true);
    for (const s of ['done', 'cancelled']) expect(deletionHoldsAccount(at(s))).toBe(false);
    expect(deletionHoldsAccount(null)).toBe(false);
  });

  it('labels each state', () => {
    expect(deletionLabel(at('scheduled'))).toBe('Deleting 24 Jan 2027');
    expect(deletionLabel(at('deleting'))).toBe('Being deleted');
    expect(deletionLabel(at('failed'))).toBe('Deletion failed');
    expect(deletionRunning(at('backing_up'))).toBe(true);
    expect(deletionTone(at('scheduled'))).toBe('suspended');
    expect(deletionTone(at('failed'))).toBe('failed');
  });
});
