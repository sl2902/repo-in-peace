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

/**
 * While the tour selects the stones one by one (the pink ring), their detail panel is kept hidden, so the legend beside it stays open
 * with its entry marked. Hidden, the panel neither closes other panels nor moves the camera.
 */
let detailHidden = false;
const detailListeners = new Set<() => void>();
export const isDetailHidden = (): boolean => detailHidden;
export function setDetailHidden(hidden: boolean): void {
  if (detailHidden === hidden) return;
  detailHidden = hidden;
  for (const l of [...detailListeners]) l();
}
const subscribeDetail = (l: () => void): (() => void) => {
  detailListeners.add(l);
  return () => detailListeners.delete(l);
};
export const useDetailHidden = (): boolean => useSyncExternalStore(subscribeDetail, isDetailHidden, isDetailHidden);
