import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { factRule, factRuleSentence, hotSpan, hotSpanText } from './vocabulary';
import type { Thresholds } from './graveyard-schema';

const t: Thresholds = { staleAfterDays: 1, ancientAfterDays: 3, decayCapDays: 6, hotCommits: 10, hotWindowDays: 30 };
const SNAPSHOT = '2026-11-25T17:00:00.000Z';
const daysBefore = (d: number): string => new Date(Date.parse(SNAPSHOT) - d * 86_400_000).toISOString();

describe('the adaptive hot window', () => {
  it('a repository older than the window (or a file without the date) keeps the window', () => {
    expect(hotSpan({ thresholds: t, snapshotDate: SNAPSHOT })).toEqual({ kind: 'window', days: 30 });
    expect(hotSpan({ thresholds: t, snapshotDate: SNAPSHOT, historyStartDate: daysBefore(400) })).toEqual({ kind: 'window', days: 30 });
    expect(hotSpan({ thresholds: t, snapshotDate: SNAPSHOT, historyStartDate: daysBefore(30) })).toEqual({ kind: 'window', days: 30 }); // exactly the window
    expect(factRule('hot', t, hotSpan({ thresholds: t, snapshotDate: SNAPSHOT }))).toBe('10+ commits in the 30 days before the snapshot');
  });

  it('a repository younger than the window counts its whole history, worded that way', () => {
    const span = hotSpan({ thresholds: t, snapshotDate: SNAPSHOT, historyStartDate: daysBefore(6.2) });
    expect(span).toEqual({ kind: 'history', days: 6 });
    expect(hotSpanText(span)).toBe('since the repository began, 6 days before the snapshot');
    expect(factRule('hot', t, span)).toBe('10+ commits since the repository began, 6 days before the snapshot');
    expect(factRuleSentence('hot', t, span)).toBe('10+ commits since the repository began, 6 days before the snapshot.');
    // Begun within the last day: "1 day", never "0 days".
    expect(hotSpan({ thresholds: t, snapshotDate: SNAPSHOT, historyStartDate: daysBefore(0.1) })).toEqual({ kind: 'history', days: 1 });
  });

  it('switches exactly at the window: history only for a start inside it, and never more days than the window', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 200, noNaN: true }), fc.integer({ min: 1, max: 90 }), (age, window) => {
        const th = { ...t, hotWindowDays: window };
        const span = hotSpan({ thresholds: th, snapshotDate: SNAPSHOT, historyStartDate: daysBefore(age) });
        expect(span.kind).toBe(age < window ? 'history' : 'window');
        expect(span.days).toBeLessThanOrEqual(window);
        expect(span.days).toBeGreaterThanOrEqual(1);
      }),
    );
  });
});
