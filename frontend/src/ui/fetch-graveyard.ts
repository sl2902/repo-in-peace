import type { Graveyard } from '@shared/graveyard-schema';
import { checkGraveyardData } from '../model/graveyard-load';

/**
 * Fetches one data file and says what came back. The only place the scene makes a network request, and it makes
 * exactly one: for the file it was asked for, from this site. `fetch` is passed in so the failure cases can be
 * tested without a browser or a server.
 */

export type FetchOutcome =
  | { kind: 'ready'; graveyard: Graveyard }
  | { kind: 'error'; title: string; message: string; details: string[] }
  /** The request was cancelled because the page moved on (for example React starting the effect again). Not an error. */
  | { kind: 'aborted' };

const error = (title: string, message: string, details: string[] = []): FetchOutcome => ({ kind: 'error', title, message, details });

const isAbort = (e: unknown, signal: AbortSignal | undefined): boolean =>
  signal?.aborted === true || (e instanceof Error && e.name === 'AbortError');

/**
 * @param name the graveyard's name, as it appears in messages
 * @param url where to fetch it from
 */
export async function fetchGraveyard(
  name: string,
  url: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = (input, init) => fetch(input, init),
): Promise<FetchOutcome> {
  let response: Response;
  try {
    response = await fetchImpl(url, signal === undefined ? undefined : { signal });
  } catch (e) {
    if (isAbort(e, signal)) return { kind: 'aborted' };
    return error('The gates are stuck', "The graveyard couldn't be fetched. Check your connection and try again.");
  }

  // A development server answers a missing file with its own page and status 200, so a page of HTML counts as missing too.
  const contentType = response.headers.get('content-type') ?? '';
  if (response.status === 404 || (response.ok && contentType.includes('text/html'))) {
    return error('No such graveyard', `Nobody is buried at graveyards/${name}.graveyard.json. Go back and pick a graveyard on the boot screen.`);
  }
  if (!response.ok) {
    return error('The gates are stuck', `The server answered ${response.status}${response.statusText ? ` ${response.statusText}` : ''} for graveyards/${name}.graveyard.json. Try again in a moment.`);
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch (e) {
    if (isAbort(e, signal)) return { kind: 'aborted' };
    return error("That doesn't look like a graveyard", `graveyards/${name}.graveyard.json isn't JSON. Make it again with the analyser.`);
  }

  const checked = checkGraveyardData(data);
  if (checked.ok) return { kind: 'ready', graveyard: checked.graveyard };

  const titles = {
    'not-a-graveyard': "That doesn't look like a graveyard",
    'wrong-version': 'A graveyard from another era',
    invalid: 'Some graves are out of order',
  } as const;
  return error(titles[checked.kind], checked.message, checked.details);
}
