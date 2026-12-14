import { QuantityText } from '@weasel-js/ui/components/QuantityText';
import { WHOLE_PERCENT } from './format';
import { queueMetricOf, useQueueMetricColor } from './queueMetric';
import type { ListedLedger } from './saturation.types';
import { SaturatedGlyph } from './SaturatedGlyph';
import s from './SaturationTag.module.css';

/** `ledger`'s saturation as a tag filled with the color the map and the queue give it, scaled over `ledgers`; a dash on
 *  black where there is no ledger or it has no saturation yet. */
export function SaturationTag({ ledger, ledgers }: { ledger: ListedLedger | undefined; ledgers: readonly ListedLedger[] }) {
  const colorOf = useQueueMetricColor('saturation', ledgers);
  const share = queueMetricOf('saturation', ledger);
  const color = share === null ? null : colorOf(ledger);
  return (
    <span
      className={s.tag}
      ref={(el) => { if (color) el?.style.setProperty('--ramp-color', color); else el?.style.removeProperty('--ramp-color'); }}
      data-tinted={color ? '' : undefined}
      data-empty={share === null ? '' : undefined}
      title="Saturation: how much of this area's scour is spent, as the map colors it"
    >
      <span className={s.glyph} role="img" aria-label="saturated"><SaturatedGlyph /></span>
      {share === null ? '–' : <QuantityText value={share} display={WHOLE_PERCENT} />}
    </span>
  );
}
