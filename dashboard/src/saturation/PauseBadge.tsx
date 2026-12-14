import type { ScourLive } from './saturation.types';
import s from './PauseBadge.module.css';

/** A live run's pause (`skulkr scour pause`, docs/scour.md "Pausing"): `pausing` while it finishes its current pass or
 *  batch, `paused` once it holds; nothing while its kind is not paused. */
export function PauseBadge({ run }: { run: Pick<ScourLive, 'does' | 'paused' | 'held'> }) {
  if (!run.paused) return null;
  const unit = run.does === 'fix' ? 'batch' : 'pass';
  return run.held
    ? <span className={`${s.pause} ${s.held}`} title={`Holding before its next ${unit} until \`skulkr scour pause --clear\``}>paused</span>
    : <span className={s.pause} title={`Paused by \`skulkr scour pause\`: holds once its current ${unit} ends`}>pausing</span>;
}
