import { AreaName } from './areaNames';
import { splitDirsOf, type DirShare } from './dirShares';
import s from './SplitDetail.module.css';

const num = (n: number | null) => (n === null ? '–' : n.toLocaleString('en-US'));

const rowsOf = (dirs: readonly DirShare[]) => dirs.map((d) => (
  <tr key={d.dir}><td className={s.path}>{d.dir}</td><td className={s.n}>{num(d.files)}</td><td className={s.n}>{num(d.lines)}</td></tr>
));

/** A split's or carry's files and lines by directory: before, as one list of every file that moved, and after, each
 *  part's. A carry's donor kept files no line records, so its before is only what moved. */
export function SplitByDir({ moves, donor, carry, onPick }: {
  moves: Parameters<typeof splitDirsOf>[0]; donor: string; carry: boolean; onPick: (id: string) => void;
}) {
  const dirs = splitDirsOf(moves);
  if (!dirs) return null;
  const head = <thead><tr><th scope="col">{dirs.base ? <span className={s.path}>{dirs.base}</span> : 'Directory'}</th><th scope="col" className={s.n}>Files</th><th scope="col" className={s.n}>Lines</th></tr></thead>;
  return (
    <div className={s.dirs} aria-label="files by directory">
      <section>
        <h3 className={s.to}>Before <span className={s.counts}>{carry ? `what left ${donor}` : donor}</span></h3>
        <table className={s.sizes}>{head}<tbody>{rowsOf(dirs.before)}</tbody></table>
      </section>
      <section>
        <h3 className={s.to}>After</h3>
        <table className={s.sizes}>
          {head}
          {dirs.after.map((a) => (
            <tbody key={a.to}>
              <tr><th scope="rowgroup" colSpan={3} className={s.part}><button type="button" className={s.area} onClick={() => onPick(a.to)}><AreaName id={a.to} /></button></th></tr>
              {rowsOf(a.dirs)}
            </tbody>
          ))}
        </table>
      </section>
    </div>
  );
}
