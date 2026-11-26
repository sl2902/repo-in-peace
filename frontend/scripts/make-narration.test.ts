import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { INSTRUCTIONS, SPEED, VOICE, makeNarration, mp3Seconds, parseArgs, stepHash, type Io, type Manifest, type NarrationStep, type Options, type SpeechRequest } from './make-narration';

/** An MP3 of `frames` silent MPEG-1 layer III frames, 128 kbit/s at 44.1 kHz (417 bytes and 1152 samples each). */
function fakeMp3(frames: number, { id3 = false, xing = false } = {}): Uint8Array {
  const frame = new Uint8Array(417);
  frame.set([0xff, 0xfb, 0x90, 0x00]);
  const parts: Uint8Array[] = [];
  if (id3) parts.push(new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 20]), new Uint8Array(20));
  if (xing) {
    const info = frame.slice();
    info.set([...'Xing'].map((c) => c.charCodeAt(0)), 36);
    parts.push(info);
  }
  for (let i = 0; i < frames; i++) parts.push(frame);
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) (out.set(p, at), (at += p.length));
  return out;
}
const FRAME_S = 1152 / 44100;

const STEPS: NarrationStep[] = [
  { id: 'intro', text: 'In nineteen ninety-three there was F S N.' },
  { id: 'idea', text: 'Every file is a stone.' },
  { id: 'end', text: 'Try it on yours.' },
];

let dirs: string[] = [];
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});
function setUp() {
  const outDir = mkdtempSync(join(tmpdir(), 'rip-narration-'));
  const takesDir = mkdtempSync(join(tmpdir(), 'rip-takes-'));
  dirs.push(outDir, takesDir);
  const sent: SpeechRequest[] = [];
  const lines: string[] = [];
  // Each clip is as many frames as its text has characters, so durations differ by step.
  const client = async (r: SpeechRequest) => (sent.push(r), fakeMp3(r.input.length));
  const io: Io = { outDir, takesDir, log: (l) => lines.push(l), confirm: async () => true };
  const manifest = () => JSON.parse(readFileSync(join(outDir, 'manifest.json'), 'utf8')) as Manifest;
  return { outDir, takesDir, sent, lines, client, io, manifest };
}
const opts = (o: Partial<Options> = {}): Options => ({ only: [], force: false, dryRun: false, ...o });

describe('mp3Seconds', () => {
  it('adds up the frames, skipping an ID3 tag and a Xing header', () => {
    expect(mp3Seconds(fakeMp3(100))).toBeCloseTo(100 * FRAME_S, 6);
    expect(mp3Seconds(fakeMp3(100, { id3: true, xing: true }))).toBeCloseTo(100 * FRAME_S, 6);
    expect(() => mp3Seconds(new Uint8Array(50))).toThrow(/no MP3 frames/);
  });
  it('reads MPEG-2 frames (24 kHz, 576 samples)', () => {
    const frame = new Uint8Array(Math.floor((72 * 32000) / 24000));
    frame.set([0xff, 0xf3, 0x44, 0x00]); // MPEG-2 layer III, 32 kbit/s, 24 kHz
    const bytes = new Uint8Array(frame.length * 10);
    for (let i = 0; i < 10; i++) bytes.set(frame, i * frame.length);
    expect(mp3Seconds(bytes)).toBeCloseTo((10 * 576) / 24000, 6);
  });
});

describe('P4: only what changed is sent', () => {
  it('a first run sends every step and writes the clips and the manifest', async () => {
    const t = setUp();
    const s = await makeNarration(STEPS, t.client, opts(), t.io);
    expect(t.sent.map((r) => r.input)).toEqual(STEPS.map((x) => x.text));
    expect(t.sent.every((r) => r.model === 'gpt-4o-mini-tts' && r.voice === VOICE && r.instructions === INSTRUCTIONS && r.speed === 1 && r.response_format === 'mp3')).toBe(true);
    for (const x of STEPS) expect(existsSync(join(t.outDir, `${x.id}.mp3`))).toBe(true);
    const m = t.manifest();
    expect(Object.keys(m.steps)).toEqual(['end', 'idea', 'intro']);
    expect(m.steps['intro']).toEqual({ file: '/tour/intro.mp3', seconds: Math.round(STEPS[0]!.text.length * FRAME_S * 1000) / 1000, hash: stepHash(STEPS[0]!) });
    expect(s).toMatchObject({ generated: ['intro', 'idea', 'end'], skipped: [], sent: STEPS.reduce((n, x) => n + x.text.length, 0) });
  });

  it('unchanged steps are never sent; changing any step regenerates exactly that one', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: STEPS.length - 1 }), fc.constantFrom('text', 'voice', 'instructions'), async (i, what) => {
        const t = setUp();
        await makeNarration(STEPS, t.client, opts(), t.io);
        const before = t.manifest();
        t.sent.length = 0;
        expect((await makeNarration(STEPS, t.client, opts(), t.io)).generated).toEqual([]);
        expect(t.sent).toEqual([]);

        const changed = STEPS.map((x, j) => (j !== i ? x : what === 'text' ? { ...x, text: `${x.text} Again.` } : what === 'voice' ? { ...x, voice: 'ash' } : { ...x, instructions: 'Whispered.' }));
        const s = await makeNarration(changed, t.client, opts(), t.io);
        expect(s.generated).toEqual([STEPS[i]!.id]);
        expect(t.sent.map((r) => r.input)).toEqual([changed[i]!.text]);
        if (what === 'instructions') expect(t.sent[0]!.instructions).toBe('Whispered.');
        const after = t.manifest();
        for (const x of STEPS) if (x.id !== STEPS[i]!.id) expect(after.steps[x.id]).toEqual(before.steps[x.id]);
        expect(after.steps[STEPS[i]!.id]!.hash).toBe(stepHash(changed[i]!));
      }),
      { numRuns: 6 },
    );
  });

  it('a missing clip is generated again even if the manifest has it', async () => {
    const t = setUp();
    await makeNarration(STEPS, t.client, opts(), t.io);
    rmSync(join(t.outDir, 'idea.mp3'));
    t.sent.length = 0;
    expect((await makeNarration(STEPS, t.client, opts(), t.io)).generated).toEqual(['idea']);
  });

  it('--dry-run sends nothing and writes nothing, and counts what it would send', async () => {
    const t = setUp();
    const s = await makeNarration(STEPS, t.client, opts({ dryRun: true }), t.io);
    expect(t.sent).toEqual([]);
    expect(existsSync(join(t.outDir, 'manifest.json'))).toBe(false);
    expect(s).toMatchObject({ generated: [], sent: 0, characters: STEPS.reduce((n, x) => n + x.text.length, 0) });
    expect(t.lines.at(-1)).toMatch(/would generate 3, 0 unchanged, \d+ characters\. Nothing sent\./);
  });

  it('--only limits the run; with --force it regenerates that step', async () => {
    const t = setUp();
    await makeNarration(STEPS, t.client, opts({ only: ['idea'] }), t.io);
    expect(t.sent.map((r) => r.input)).toEqual([STEPS[1]!.text]);
    expect(Object.keys(t.manifest().steps)).toEqual(['idea']);
    t.sent.length = 0;
    expect((await makeNarration(STEPS, t.client, opts({ only: ['idea'] }), t.io)).generated).toEqual([]);
    expect((await makeNarration(STEPS, t.client, opts({ only: ['idea'], force: true }), t.io)).generated).toEqual(['idea']);
    await expect(makeNarration(STEPS, t.client, opts({ only: ['nope'] }), t.io)).rejects.toThrow(/no step nope/);
  });

  it('--force alone asks first, and a "no" sends nothing', async () => {
    const t = setUp();
    await makeNarration(STEPS, t.client, opts(), t.io);
    t.sent.length = 0;
    const asked: string[] = [];
    const no = { ...t.io, confirm: async (q: string) => (asked.push(q), false) };
    expect((await makeNarration(STEPS, t.client, opts({ force: true }), no)).sent).toBe(0);
    expect(asked).toEqual([`Regenerate all 3 steps (${STEPS.reduce((n, x) => n + x.text.length, 0)} characters)? [y/N] `]);
    expect(t.sent).toEqual([]);
    expect((await makeNarration(STEPS, t.client, opts({ force: true }), t.io)).generated).toHaveLength(3);
  });

  it('a take in another voice goes to the takes folder and leaves the tour\'s files alone', async () => {
    const t = setUp();
    await makeNarration(STEPS, t.client, opts(), t.io);
    const before = readFileSync(join(t.outDir, 'manifest.json'), 'utf8');
    t.sent.length = 0;
    const s = await makeNarration(STEPS, t.client, opts({ only: ['intro'], voice: 'ash' }), t.io);
    expect(t.sent.map((r) => r.voice)).toEqual(['ash']);
    expect(s.written).toEqual([join(t.takesDir, 'intro.ash.1x.mp3')]);
    expect(readFileSync(join(t.outDir, 'manifest.json'), 'utf8')).toBe(before);
  });

  it('--speed regenerates every clip at that speed, and later runs keep it', async () => {
    const t = setUp();
    await makeNarration(STEPS, t.client, opts(), t.io);
    t.sent.length = 0;
    expect((await makeNarration(STEPS, t.client, opts({ speed: 1.1 }), t.io)).generated).toEqual(['intro', 'idea', 'end']);
    expect(t.sent.every((r) => r.speed === 1.1)).toBe(true);
    expect(t.manifest().speed).toBe(1.1);
    t.sent.length = 0;
    expect((await makeNarration(STEPS, t.client, opts(), t.io)).generated).toEqual([]); // no flag: 1.1 is kept, nothing sent
    const changed = STEPS.map((x, j) => (j === 0 ? { ...x, text: `${x.text} Again.` } : x));
    await makeNarration(changed, t.client, opts(), t.io);
    expect(t.sent.map((r) => r.speed)).toEqual([1.1]);
    // Back to the default: every clip again, and the manifest no longer names a speed.
    expect((await makeNarration(changed, t.client, opts({ speed: SPEED }), t.io)).generated).toHaveLength(3);
    expect(t.manifest()).not.toHaveProperty('speed');
  });

  it('--speed with --only is refused unless it is a take, so the tour never mixes speeds', async () => {
    const t = setUp();
    await expect(makeNarration(STEPS, t.client, opts({ only: ['intro'], speed: 1.2 }), t.io)).rejects.toThrow(/without --only/);
    const s = await makeNarration(STEPS, t.client, opts({ only: ['intro'], voice: 'shimmer', speed: 1.2 }), t.io);
    expect(s.written).toEqual([join(t.takesDir, 'intro.shimmer.1.2x.mp3')]);
    expect(t.sent.map((r) => r.speed)).toEqual([1.2]);
  });

  it('without a client (no OPENAI_API_KEY) it refuses, except for a dry run', async () => {
    const t = setUp();
    await expect(makeNarration(STEPS, null, opts(), t.io)).rejects.toThrow(/OPENAI_API_KEY/);
    await expect(makeNarration(STEPS, null, opts({ dryRun: true }), t.io)).resolves.toMatchObject({ sent: 0 });
  });
});

describe('parseArgs', () => {
  it('reads the flags', () => {
    expect(parseArgs(['--only', 'intro', '--only', 'end', '--force'])).toEqual({ only: ['intro', 'end'], force: true, dryRun: false });
    expect(parseArgs(['--dry-run'])).toEqual({ only: [], force: false, dryRun: true });
    expect(parseArgs(['--only', 'intro', '--voice', 'ash'])).toMatchObject({ voice: 'ash' });
    expect(parseArgs(['--voice', 'ash'])).toHaveProperty('problem');
    expect(parseArgs(['--only'])).toHaveProperty('problem');
    expect(parseArgs(['--loud'])).toHaveProperty('problem');
    expect(parseArgs(['--speed', '1.15'])).toMatchObject({ speed: 1.15 });
    for (const bad of ['0.1', '5', 'fast']) expect(parseArgs(['--speed', bad])).toHaveProperty('problem');
  });
});
