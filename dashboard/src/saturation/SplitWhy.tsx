import { AreaName } from './areaNames';
import type { MoveRule, MoveWhy } from './saturation.types';
import { CommitLink } from './CommitLink';
import s from './SplitDetail.module.css';

const num = (n: number) => n.toLocaleString('en-US');

/** The rule that cut the areas, as a sentence. */
const ruleText = (r: MoveRule): string => {
  if (r.by === 'rename') return 'The rename table gave these files an area of a new name.';
  if (r.by === 'subareas') {
    return r.target === null ? `${r.parent} is a control, left whole.`
      : `${r.parent} is cut into parts of about ${num(r.target)} lines once it holds over ${num(Math.round(r.target * r.tolerance))}.`;
  }
  const caps = `at most ${num(r.maxFiles)} files${r.maxLines ? ` and ${num(r.maxLines)} lines` : ''}`;
  const slack = r.tolerance > 1 ? `, a directory up to ${r.tolerance}× over staying whole` : '';
  return r.by === 'imports'
    ? `The partition groups each directory's files by what they import, into areas of ${caps}${slack}. A change to a file's imports or size can regroup its neighbors.`
    : `The partition cuts each directory's files in path order into areas of ${caps}${slack}. A file added, removed, or grown shifts the cut.`;
};

/**
 * Why a split or carry moved what it did: the rule that cut the areas, how the areas that traded files with the
 * donor's stood at its ledger's commit and at the cut, the files that came or went between, and the commits that
 * changed them.
 */
export function SplitWhy({ why, from, onPick }: { why: MoveWhy; from: string | undefined; onPick: (id: string) => void }) {
  const ids = [...new Set([...why.before, ...why.after].map((a) => a.id))].sort();
  const was = new Map(why.before.map((a) => [a.id, a]));
  const now = new Map(why.after.map((a) => [a.id, a]));
  const cell = (a: { files: number; lines: number } | undefined) => (a
    ? <><td className={s.n}>{num(a.files)}</td><td className={s.n}>{num(a.lines)}</td></>
    : <><td className={s.n}>—</td><td className={s.n} /></>);
  return (
    <section className={s.why} aria-label="why">
      <h3 className={s.to}>Why</h3>
      <p className={s.rule}>{ruleText(why.rule)}</p>
      <p className={s.rule}>
        Between the donor's ledger at <code>{from?.slice(0, 10) ?? '?'}</code> and the cut at <code>{why.at.slice(0, 10)}</code>{why.derived && ' (main then; this line did not record its cut)'},{' '}
        {why.commits === 0 ? 'no commit changed these files' : `${num(why.commits)} commit${why.commits === 1 ? '' : 's'} changed these files`},
        and the areas holding them were cut like this:
      </p>
      <table className={s.sizes}>
        <thead>
          <tr><th rowSpan={2}>Area</th><th colSpan={2}>Before</th><th colSpan={2}>After</th></tr>
          <tr><th className={s.n}>Files</th><th className={s.n}>Lines</th><th className={s.n}>Files</th><th className={s.n}>Lines</th></tr>
        </thead>
        <tbody>
          {ids.map((id) => (
            <tr key={id}>
              <td><button type="button" className={s.area} onClick={() => onPick(id)}><AreaName id={id} /></button></td>
              {cell(was.get(id))}
              {cell(now.get(id))}
            </tr>
          ))}
        </tbody>
      </table>
      {why.added.length > 0 && <FileList label="Added since" files={why.added} />}
      {why.removed.length > 0 && <FileList label="Removed since" files={why.removed} />}
      {why.listed.length > 0 && <p className={s.rule}>The commits between, newest first:</p>}
      {why.listed.length > 0 && (
        <ul className={s.commits} aria-label="commits">
          {why.listed.map((c) => <li key={c.sha}><CommitLink sha={c.sha} /> {c.subject}</li>)}
          {why.commits > why.listed.length && <li className={s.more}>and {num(why.commits - why.listed.length)} older</li>}
        </ul>
      )}
    </section>
  );
}

function FileList({ label, files }: { label: string; files: readonly string[] }) {
  return (
    <div>
      <p className={s.rule}>{label}:</p>
      <ul className={s.files}>{files.map((f) => <li key={f}>{f}</li>)}</ul>
    </div>
  );
}
