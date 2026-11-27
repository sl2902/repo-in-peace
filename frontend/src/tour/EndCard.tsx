import { useEffect, useRef } from 'react';
import { NPX_COMMAND } from '../ui/BootScreen';
import { REPO_URL } from '../ui/Landing';

export const LIVE_URL = 'https://repo-in-peace-pi.vercel.app';
export const END_LINE = 'Repo In Peace found its own dead code. Try it on yours.';
export const CREDIT = 'Built with Kiro for Kiroween 2026: specs, steering, hooks, a custom agent and MCP.';

/** The tour's last card, over the scene (guided-tour Req 1.3): the line, the command, the links, and the two ways on. */
export function EndCard({ onEnter, onReplay }: { onEnter: () => void; onReplay: () => void }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <div className="tour-end" role="dialog" aria-modal="false" aria-labelledby="tour-end-title">
      <h2 id="tour-end-title" className="tour-end-title">
        Repo In Peace
      </h2>
      <p className="tour-end-line">{END_LINE}</p>
      <pre className="tour-end-command">
        <code>{NPX_COMMAND}</code>
      </pre>
      <p className="tour-end-links">
        <a href={LIVE_URL}>{LIVE_URL.replace('https://', '')}</a> · <a href={REPO_URL}>{REPO_URL.replace('https://', '')}</a>
      </p>
      <div className="tour-end-actions">
        <button ref={first} type="button" className="tour-primary" onClick={onEnter}>
          Enter the graveyard
        </button>
        <button type="button" onClick={onReplay}>
          Replay tour
        </button>
      </div>
      <p className="tour-end-credit">{CREDIT}</p>
    </div>
  );
}
