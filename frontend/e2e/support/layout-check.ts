import type { Page } from '@playwright/test';

/**
 * One layout check for every screen (responsive request): what is on screen now, measured in the page. Reports
 * - overlaps between the visible boxes it is given (panels, bars, buttons, the caption band), except a box and what it contains;
 * - text that overflows its box (scroll size larger than client size, with no scrolling allowed there);
 * - button labels that wrap onto a second line;
 * - boxes partly off-screen.
 */
export interface LayoutProblem {
  kind: 'overlap' | 'overflow' | 'wrapped' | 'off-screen';
  what: string;
}

export const LAYOUT_BOXES = [
  '.stats', '.list', '.legend', '.detail:not([style*="hidden"])', '.controls-buttons', '.controls-help', '.search',
  '.tour-band', '.tour-controls', '.tour-end', '.hover-label', '.landing-content', '.terminal', '.digging',
].join(', ');

export async function layoutProblems(page: Page, selector: string = LAYOUT_BOXES): Promise<LayoutProblem[]> {
  return page.evaluate((sel) => {
    const out: Array<{ kind: 'overlap' | 'overflow' | 'wrapped' | 'off-screen'; what: string }> = [];
    const W = window.innerWidth;
    const H = window.innerHeight;
    const shown = (el: Element): boolean => {
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 1 && r.height > 1;
    };
    const name = (el: Element): string => {
      const c = typeof el.className === 'string' ? el.className.split(' ')[0] : '';
      const label = (el.getAttribute('aria-label') ?? (el as HTMLElement).innerText ?? '').trim().split('\n')[0]!.slice(0, 30);
      return `${el.tagName.toLowerCase()}${c ? '.' + c : ''}${label ? ` "${label}"` : ''}`;
    };
    const boxes = [...document.querySelectorAll(sel)].filter(shown);
    // Overlaps: between boxes neither of which contains the other.
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        if (a.contains(b) || b.contains(a)) continue;
        const r = a.getBoundingClientRect();
        const q = b.getBoundingClientRect();
        const dx = Math.min(r.right, q.right) - Math.max(r.left, q.left);
        const dy = Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top);
        if (dx > 1 && dy > 1) out.push({ kind: 'overlap', what: `${name(a)} × ${name(b)} (${Math.round(dx)}×${Math.round(dy)} px)` });
      }
    }
    // Off-screen.
    for (const el of boxes) {
      const r = el.getBoundingClientRect();
      if (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1) out.push({ kind: 'off-screen', what: `${name(el)} at ${Math.round(r.left)},${Math.round(r.top)}–${Math.round(r.right)},${Math.round(r.bottom)} in ${W}×${H}` });
    }
    // Wrapped button labels, and text that spills out of a box that doesn't scroll.
    for (const el of document.querySelectorAll('button, [role="button"], .tour-caption, .hover-label, .panel-toggle')) {
      if (!shown(el)) continue;
      const s = getComputedStyle(el);
      if (el.tagName === 'BUTTON' || el.classList.contains('panel-toggle')) {
        const lh = Number.parseFloat(s.lineHeight) || Number.parseFloat(s.fontSize) * 1.25;
        const range = document.createRange();
        range.selectNodeContents(el);
        const lines = [...range.getClientRects()].reduce((set, rc) => (rc.height > 0 ? set.add(Math.round(rc.top / (lh * 0.5))) : set), new Set<number>()).size;
        if (lines > 1 && (el.textContent ?? '').trim().length > 1 && el.getBoundingClientRect().height > lh * 1.6) out.push({ kind: 'wrapped', what: name(el) });
      }
      const scrolls = /(auto|scroll)/.test(s.overflowY + s.overflowX);
      if (!scrolls && (el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 2) && s.textOverflow !== 'ellipsis') out.push({ kind: 'overflow', what: name(el) });
    }
    return out;
  }, selector);
}
