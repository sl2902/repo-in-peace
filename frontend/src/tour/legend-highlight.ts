import { useSyncExternalStore } from 'react';
import type { LegendId } from '../model/legend';

/** The legend entry the guided tour points at while it shows a stone of that kind, or null. */
let current: LegendId | null = null;
const listeners = new Set<() => void>();

export const getLegendHighlight = (): LegendId | null => current;
export function setLegendHighlight(id: LegendId | null): void {
  if (current === id) return;
  current = id;
  for (const l of [...listeners]) l();
}
const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useLegendHighlight = (): LegendId | null => useSyncExternalStore(subscribe, getLegendHighlight, getLegendHighlight);
