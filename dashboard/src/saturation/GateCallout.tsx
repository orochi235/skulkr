import { Tooltip } from '@weasel-js/ui/components/Tooltip';
import type { Gate } from './GateChart';
import type { SaturationPass } from './saturation.types';
import s from './GateCallout.module.css';

/** Every gate's figure at one pass beside the threshold it is drawn against, by the pass's guide (`anchor`, client
 *  coordinates); a gate switched on that would stop the delve there set in the secondary accent. */
export function GateCallout({ pass, gates, anchor }: {
  pass: SaturationPass; gates: readonly Gate[]; anchor: { x: number; y: number; width: number; height: number };
}) {
  // Under 1 is where a gate stops the delve; one switched off stops nothing.
  const trips = (g: Gate) => { const r = g.ratioOf(pass); return !g.off && r !== null && r < 1; };
  return (
    <Tooltip open anchorRect={anchor} placement="right" offset={10} className={s.callout}>
      <div className={s.head}>Pass {pass.n} · {pass.source} · {pass.new} new</div>
      <table className={s.table}>
        <tbody>
          {gates.map((g) => (
            <tr key={g.key} className={trips(g) ? `${g.className} ${s.trips}` : g.className}>
              <th scope="row"><span className={s.swatch} />{g.label}</th>
              <td className={s.num}>{g.figureOf(pass)}</td>
              <td className={s.stop}>{g.stop}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Tooltip>
  );
}
