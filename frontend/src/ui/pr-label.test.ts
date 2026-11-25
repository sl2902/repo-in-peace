import { describe, expect, it } from 'vitest';
import { prRecordLabel } from './pr-label';

describe('prRecordLabel', () => {
  it('the tour\'s preview says no pull request was opened', () => {
    expect(prRecordLabel({ action: 'bury', number: 0, existing: false, preview: true })).toBe('Preview: no pull request opened');
    expect(prRecordLabel({ action: 'resurrect', number: 0, existing: false, preview: true })).toBe('Preview: no pull request opened');
  });
  it('real ones keep their wording', () => {
    expect(prRecordLabel({ action: 'bury', number: 7, existing: false })).toBe('Pull request #7 opened');
    expect(prRecordLabel({ action: 'bury', number: 7, existing: true })).toBe('Pull request #7 was already open');
    expect(prRecordLabel({ action: 'resurrect', number: 9, existing: true, found: true })).toBe('Resurrected: PR #9 is open');
  });
});
