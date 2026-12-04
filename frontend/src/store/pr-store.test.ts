import { afterEach, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { recordFoundPrs } from './pr-store';
import { clearPrSession, getPrSession, graveKey, recordPr, restorePrs, setPrRequest, stashPrs, subscribePrSession, type PrRecord } from './pr-store';

afterEach(() => clearPrSession());
const record = { action: 'bury' as const, number: 4, url: null, existing: false, fake: true, openedAt: 10 };

describe('the session store', () => {
  it('records a pull request per grave, ending its request, and tells listeners', () => {
    let calls = 0;
    const stop = subscribePrSession(() => calls++);
    setPrRequest('file', 'a.ts', { state: 'opening', startedAt: 1 });
    expect(getPrSession().requests.get(graveKey('file', 'a.ts'))).toEqual({ state: 'opening', startedAt: 1 });
    recordPr('file', 'a.ts', record);
    expect(getPrSession().prs.get('file:a.ts')).toEqual(record);
    expect(getPrSession().requests.has('file:a.ts')).toBe(false);
    expect(calls).toBe(2);
    stop();
  });

  it('gives a new snapshot on every change and the same one otherwise', () => {
    const a = getPrSession();
    expect(getPrSession()).toBe(a);
    setPrRequest('ghost', 'b.ts', { state: 'confirming' });
    const b = getPrSession();
    expect(b).not.toBe(a);
    setPrRequest('ghost', 'b.ts', null);
    setPrRequest('ghost', 'b.ts', null); // nothing to clear: no change
    expect(getPrSession().requests.size).toBe(0);
  });

  it('takes no new request for a grave that has a pull request, and keeps file and ghost apart', () => {
    recordPr('file', 'x.ts', record);
    setPrRequest('file', 'x.ts', { state: 'confirming' });
    expect(getPrSession().requests.has('file:x.ts')).toBe(false);
    setPrRequest('ghost', 'x.ts', { state: 'confirming' });
    expect(getPrSession().requests.has('ghost:x.ts')).toBe(true);
  });

  it('is cleared when the scene is left', () => {
    recordPr('file', 'x.ts', record);
    clearPrSession();
    expect(getPrSession().prs.size).toBe(0);
  });
});

describe('P5: the tour\'s snapshot state', () => {
  const rec = (n: number, found = false): PrRecord => ({ action: 'bury', number: n, url: null, existing: found, fake: true, openedAt: n, ...(found ? { found: true as const } : {}) });
  it('stash then restore gives back the session exactly; while stashed, none of the paths has a record', () => {
    fc.assert(
      fc.property(fc.subarray(['a.ts', 'b.ts', 'c.ts', 'd.ts']), fc.subarray(['a.ts', 'b.ts', 'c.ts', 'd.ts']), fc.boolean(), (inSession, toStash, preview) => {
        clearPrSession();
        inSession.forEach((p, i) => recordPr('file', p, rec(i + 1, i % 2 === 0)));
        const before = getPrSession().prs;
        stashPrs(toStash);
        for (const p of toStash) expect(getPrSession().prs.has(graveKey('file', p))).toBe(false);
        for (const p of inSession.filter((x) => !toStash.includes(x))) expect(getPrSession().prs.has(graveKey('file', p))).toBe(true);
        if (preview && toStash[0]) recordPr('file', toStash[0], { ...rec(99), preview: true }); // the tour's preview
        restorePrs();
        expect([...getPrSession().prs].sort()).toEqual([...before].sort());
      }),
    );
    clearPrSession();
  });
});

it('a pull request found open while the tour runs is kept for when it ends', () => {
  clearPrSession();
  stashPrs(['a.ts']);
  recordFoundPrs([{ kind: 'file', path: 'a.ts', record: { action: 'bury', number: 4, url: null, existing: true, fake: false } }]);
  expect(getPrSession().prs.has(graveKey('file', 'a.ts'))).toBe(false);
  restorePrs();
  expect(getPrSession().prs.get(graveKey('file', 'a.ts'))).toMatchObject({ number: 4, found: true });
  clearPrSession();
});

it('restore drops the tour\'s previews but keeps a real pull request it opened (?tour=real), and leaves other graves alone', () => {
  clearPrSession();
  const real = { action: 'bury' as const, number: 12, url: null, existing: false, fake: false, openedAt: 5 };
  recordPr('file', 'mine.ts', { ...real, number: 3 }); // the visitor's own Bury before the tour, on a grave the tour doesn't use
  stashPrs(['a.ts', 'b.ts']);
  recordPr('file', 'a.ts', { ...real, number: 0, fake: true, preview: true });
  recordPr('file', 'b.ts', real);
  restorePrs();
  const prs = getPrSession().prs;
  expect(prs.has(graveKey('file', 'a.ts'))).toBe(false);
  expect(prs.get(graveKey('file', 'b.ts'))).toMatchObject({ number: 12 });
  expect(prs.get(graveKey('file', 'mine.ts'))).toMatchObject({ number: 3 });
  clearPrSession();
});
