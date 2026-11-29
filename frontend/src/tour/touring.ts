import { useSyncExternalStore } from 'react';

/**
 * While the guided tour runs (not at its end card), the app's own controls that could derail it are not in the page: ← Graveyards,
 * Reset view, the controls help, the panel headers' toggles and the search box (guided-tour spec, revisions). The tour still opens
 * panels itself, and shows the search box for the step that types in it (`search`). The speaker button stays.
 */
export interface Touring {
  on: boolean;
  /** The search box is shown for the step that uses it. */
  search: boolean;
}
const OFF: Touring = { on: false, search: false };
let state: Touring = OFF;
const listeners = new Set<() => void>();

export const getTouring = (): Touring => state;
export function setTouring(next: Touring): void {
  if (state.on === next.on && state.search === next.search) return;
  state = next.on ? { ...next } : OFF;
  for (const l of [...listeners]) l();
}
const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useTouring = (): Touring => useSyncExternalStore(subscribe, getTouring, getTouring);
