/**
 * Writes the guided tour's narration (guided-tour spec): one MP3 per step in public/tour/ and public/tour/manifest.json, from
 * src/tour/narration.json, with OpenAI's text-to-speech. Only steps whose words or voice settings changed are sent again.
 * Reads OPENAI_API_KEY from the environment or frontend/.env.local.
 *
 *   npm run narration -- --dry-run                    # what it would generate, and how many characters; sends nothing
 *   npm run narration -- --only intro --voice ash     # a take in another voice, to the temp folder (the tour's files untouched)
 *   npm run narration                                 # every changed or missing step
 *   npm run narration -- --only bury --force          # that step again, even if unchanged
 *   npm run narration -- --force                      # every step again (asks first)
 *   npm run narration -- --speed 1.1                  # every step faster; the speed is kept in the manifest for later runs
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

// ---- Settings (changing one regenerates the steps it affects; SPEED is the default until `--speed` saves another in the manifest) ----
export const MODEL = 'gpt-4o-mini-tts';
export const VOICE = 'shimmer';
export const SPEED = 1.0;
export const INSTRUCTIONS =
  'A calm, low storyteller telling a ghost story around a campfire. Unhurried, warm, with a hint of mischief and short dramatic pauses. Always clear and easy to understand.';
export const FORMAT = 'mp3';
/** What the API accepts. */
export const SPEED_RANGE = { min: 0.25, max: 4 } as const;

export interface NarrationStep {
  id: string;
  text: string;
  caption?: string;
  voice?: string;
  /** This step's delivery, instead of INSTRUCTIONS. */
  instructions?: string;
  /** False: a clip for the video, not a tour step (generated all the same). */
  tour?: boolean;
}
export interface Manifest {
  /** The speed of the clips, when `--speed` set one; later runs use it unless given another. */
  speed?: number;
  steps: Record<string, { file: string; seconds: number; hash: string }>;
}
export interface SpeechRequest {
  model: string;
  voice: string;
  input: string;
  speed: number;
  instructions: string;
  response_format: string;
}
/** Returns the audio's bytes. Passed in, so the test uses a fake one. */
export type SpeechClient = (request: SpeechRequest) => Promise<Uint8Array>;

export interface Options {
  only: string[];
  force: boolean;
  dryRun: boolean;
  /** A take in another voice: written to `takesDir` as `<id>.<voice>.<speed>x.mp3`, the tour's files and manifest untouched. */
  voice?: string;
  speed?: number;
}
export interface Summary {
  generated: string[];
  skipped: string[];
  /** Of the steps due (in a dry run, what would be sent). */
  characters: number;
  /** Actually sent to the API. */
  sent: number;
  /** Where the files went (the tour's folder, or the takes folder). */
  written: string[];
}

const voiceOf = (step: NarrationStep, options: Pick<Options, 'voice'>): string => options.voice ?? step.voice ?? VOICE;

export function requestOf(step: NarrationStep, voice: string, speed: number = SPEED): SpeechRequest {
  return { model: MODEL, voice, input: step.text, speed, instructions: step.instructions ?? INSTRUCTIONS, response_format: FORMAT };
}

/** What a clip depends on: its words and every voice setting (its own instructions, when it has them). */
export function stepHash(step: NarrationStep, voice: string = step.voice ?? VOICE, speed: number = SPEED): string {
  const r = requestOf(step, voice, speed);
  const key = { text: r.input, voice: r.voice, model: r.model, speed: r.speed, instructions: r.instructions, format: r.response_format };
  return createHash('sha256').update(JSON.stringify(key)).digest('hex');
}

export function parseArgs(argv: readonly string[]): Options | { problem: string } {
  const options: Options = { only: [], force: false, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--force') options.force = true;
    else if (a === '--dry-run') options.dryRun = true;
    else if (a === '--only' || a === '--voice' || a === '--speed') {
      const value = argv[++i];
      if (value === undefined || value.startsWith('--')) return { problem: `${a} needs a value.` };
      if (a === '--only') options.only.push(value);
      else if (a === '--voice') options.voice = value;
      else {
        const speed = Number(value);
        if (!Number.isFinite(speed) || speed < SPEED_RANGE.min || speed > SPEED_RANGE.max) return { problem: `--speed must be a number from ${SPEED_RANGE.min} to ${SPEED_RANGE.max}.` };
        options.speed = speed;
      }
    } else return { problem: `unknown option ${a}.` };
  }
  if (options.voice !== undefined && options.only.length === 0) return { problem: '--voice is for comparing takes: give it with --only <step>.' };
  return options;
}

// ---- MP3 duration, from its frames (MPEG audio layer III) ----

const BITRATES_V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const BITRATES_V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const RATES: Record<number, number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

/** Seconds of audio in an MP3: the sum of its frames' samples over the sample rate. A leading ID3v2 tag and a Xing/Info frame are skipped. */
export function mp3Seconds(bytes: Uint8Array): number {
  let at = 0;
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    at = 10 + (((bytes[6]! & 0x7f) << 21) | ((bytes[7]! & 0x7f) << 14) | ((bytes[8]! & 0x7f) << 7) | (bytes[9]! & 0x7f));
  }
  let seconds = 0;
  let frames = 0;
  while (at + 4 <= bytes.length) {
    const b1 = bytes[at + 1]!;
    const b2 = bytes[at + 2]!;
    if (bytes[at] !== 0xff || (b1 & 0xe0) !== 0xe0) {
      at++; // not a frame start (padding or junk between frames)
      continue;
    }
    const version = (b1 >> 3) & 3; // 3 MPEG-1, 2 MPEG-2, 0 MPEG-2.5
    const layer = (b1 >> 1) & 3; // 1 layer III
    const bitrateIndex = b2 >> 4;
    const rateIndex = (b2 >> 2) & 3;
    if (version === 1 || layer !== 1 || bitrateIndex === 0 || bitrateIndex === 15 || rateIndex === 3) {
      at++;
      continue;
    }
    const v1 = version === 3;
    const bitrate = (v1 ? BITRATES_V1 : BITRATES_V2)[bitrateIndex]! * 1000;
    const rate = RATES[version]![rateIndex]!;
    const samples = v1 ? 1152 : 576;
    const length = Math.floor(((v1 ? 144 : 72) * bitrate) / rate) + ((b2 >> 1) & 1);
    const tag = String.fromCharCode(...bytes.subarray(at + 4, Math.min(bytes.length, at + 40)));
    const header = frames === 0 && (tag.includes('Xing') || tag.includes('Info'));
    if (!header) seconds += samples / rate;
    frames++;
    at += length;
  }
  if (frames === 0) throw new Error('no MP3 frames found');
  return seconds;
}

// ---- The run ----

export interface Io {
  outDir: string;
  takesDir: string;
  log: (line: string) => void;
  /** Asked before `--force` alone regenerates every step. */
  confirm: (question: string) => Promise<boolean>;
}

const readManifest = (outDir: string): Manifest => {
  const p = join(outDir, 'manifest.json');
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as Manifest) : { steps: {} };
};

export async function makeNarration(steps: readonly NarrationStep[], client: SpeechClient | null, options: Options, io: Io): Promise<Summary> {
  const ids = new Set(steps.map((s) => s.id));
  const unknown = options.only.filter((id) => !ids.has(id));
  if (unknown.length > 0) throw new Error(`no step ${unknown.join(', ')} (the steps: ${[...ids].join(', ')})`);
  const chosen = steps.filter((s) => options.only.length === 0 || options.only.includes(s.id));
  const take = options.voice !== undefined;
  const manifest = readManifest(io.outDir);
  const speed = options.speed ?? manifest.speed ?? SPEED;
  if (options.speed !== undefined && options.only.length > 0 && !take && options.speed !== (manifest.speed ?? SPEED)) {
    throw new Error('--speed changes every clip: run it without --only (or with --voice for a take), so the tour does not mix speeds.');
  }

  const due = chosen.filter((s) => {
    if (take || options.force) return true;
    const entry = manifest.steps[s.id];
    return entry === undefined || entry.hash !== stepHash(s, s.voice ?? VOICE, speed) || !existsSync(join(io.outDir, `${s.id}.${FORMAT}`));
  });
  const summary: Summary = { generated: [], skipped: chosen.filter((s) => !due.includes(s)).map((s) => s.id), characters: due.reduce((n, s) => n + s.text.length, 0), sent: 0, written: [] };

  for (const s of due) io.log(`${options.dryRun ? 'would generate' : 'generating'} ${s.id} (${s.text.length} characters, voice ${voiceOf(s, options)}, speed ${speed})`);
  for (const id of summary.skipped) io.log(`unchanged ${id}`);
  if (options.dryRun) {
    io.log(`Dry run: would generate ${due.length}, ${summary.skipped.length} unchanged, ${summary.characters} characters. Nothing sent.`);
    return summary;
  }
  if (options.force && options.only.length === 0 && !take && !(await io.confirm(`Regenerate all ${due.length} steps (${summary.characters} characters)? [y/N] `))) {
    io.log('Nothing generated.');
    return { ...summary, skipped: chosen.map((s) => s.id) };
  }
  if (due.length > 0 && client === null) throw new Error('set OPENAI_API_KEY (in the environment or frontend/.env.local).');

  mkdirSync(take ? io.takesDir : io.outDir, { recursive: true });
  for (const s of due) {
    const voice = voiceOf(s, options);
    const audio = await client!(requestOf(s, voice, speed));
    summary.sent += s.text.length;
    const seconds = Math.round(mp3Seconds(audio) * 1000) / 1000;
    const path = take ? join(io.takesDir, `${s.id}.${voice}.${speed}x.${FORMAT}`) : join(io.outDir, `${s.id}.${FORMAT}`);
    writeFileSync(path, audio);
    summary.generated.push(s.id);
    summary.written.push(path);
    io.log(`  ${path} (${seconds.toFixed(1)} s)`);
    if (!take) {
      manifest.steps[s.id] = { file: `/tour/${s.id}.${FORMAT}`, seconds, hash: stepHash(s, s.voice ?? VOICE, speed) };
      if (speed === SPEED) delete manifest.speed;
      else manifest.speed = speed;
      // Written after every clip, so a run stopped halfway keeps what it paid for.
      writeManifest(io.outDir, manifest, ids);
    }
  }
  if (!take) writeManifest(io.outDir, manifest, ids);
  const total = steps.reduce((t, s) => t + (manifest.steps[s.id]?.seconds ?? 0), 0);
  io.log(`Generated ${summary.generated.length}, ${summary.skipped.length} unchanged, ${summary.sent} characters sent.${take ? '' : ` Clips total ${total.toFixed(1)} s.`}`);
  return summary;
}

/** Keys sorted, so the file only changes where a clip did; entries for steps no longer in the narration dropped. */
function writeManifest(outDir: string, manifest: Manifest, ids: ReadonlySet<string>): void {
  const steps = Object.fromEntries(Object.keys(manifest.steps).filter((id) => ids.has(id)).sort().map((id) => [id, manifest.steps[id]!]));
  writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify({ ...(manifest.speed !== undefined ? { speed: manifest.speed } : {}), steps }, null, 2)}\n`);
}

export function openAiClient(apiKey: string, fetchImpl: typeof fetch = fetch): SpeechClient {
  return async (request) => {
    const response = await fetchImpl('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify(request),
    });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 300).replaceAll(apiKey, '[key]');
      throw new Error(`OpenAI answered ${response.status}: ${detail}`);
    }
    return new Uint8Array(await response.arrayBuffer());
  };
}

async function main(argv: readonly string[]): Promise<number> {
  const options = parseArgs(argv);
  if ('problem' in options) {
    console.error(`Error: ${options.problem}`);
    return 1;
  }
  const narration = JSON.parse(readFileSync(new URL('../src/tour/narration.json', import.meta.url), 'utf8')) as { steps: NarrationStep[] };
  const { loadEnv } = await import('vite'); // here, so the tests that import this file don't load Vite
  const key = process.env['OPENAI_API_KEY'] ?? loadEnv('development', process.cwd(), '')['OPENAI_API_KEY'];
  const client = key ? openAiClient(key) : null;
  const io: Io = {
    outDir: fileURLToPath(new URL('../public/tour/', import.meta.url)),
    takesDir: join(tmpdir(), 'repo-in-peace-takes'),
    log: (line) => console.log(key ? line.replaceAll(key, '[key]') : line),
    confirm: async (question) => {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      const answer = await rl.question(question);
      rl.close();
      return /^y(es)?$/i.test(answer.trim());
    },
  };
  try {
    await makeNarration(narration.steps, client, options, io);
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Error: ${key ? message.replaceAll(key, '[key]') : message}`);
    return 1;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main(process.argv.slice(2)).then((code) => (process.exitCode = code));
}
