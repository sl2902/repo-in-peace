/**
 * The tour's mode (guided-tour spec, Req 4.2 revised): `?tour=real` opens real pull requests, but only in local development (the dev
 * server), for recording the demo video. A production build ignores it: the tour always runs as a preview, and visitors open pull
 * requests with the app's own Bury and Resurrect buttons.
 */
export type TourMode = 'preview' | 'real';

export function tourModeOf(search: string, dev: boolean = import.meta.env.DEV): TourMode {
  return dev && new URLSearchParams(search).get('tour') === 'real' ? 'real' : 'preview';
}
