import type { PrRecord } from '../store/pr-store';

/** What the detail panel says about a grave's pull request. */
export function prRecordLabel(record: Pick<PrRecord, 'action' | 'number' | 'existing' | 'found' | 'preview'>): string {
  if (record.preview) return 'Preview: no pull request opened';
  if (record.found) return `${record.action === 'bury' ? 'Buried' : 'Resurrected'}: PR #${record.number} is open`;
  return `Pull request #${record.number} ${record.existing ? 'was already open' : 'opened'}`;
}
