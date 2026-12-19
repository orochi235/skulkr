import { AppTitle } from '@dash/AppTitle';
import s from './TenantTitle.module.css';

/** The page's title with the project as a menu of every tenant the dashboard reads, by name, there with only one too.
 *  With `error`, the menu ends in a line saying the list is an old one, since a project added since is not in it. */
export function TenantTitle({ names, current, error, onChoose }: { names: readonly string[]; current: string; error?: string; onChoose: (name: string) => void }) {
  return (
    <AppTitle
      project={(
        <span className={s.pick}>
          <select className={s.menu} aria-label="Project" value={current} onChange={(e) => onChoose(e.target.value)}>
            {[...names].sort((a, b) => a.localeCompare(b)).map((name) => <option key={name} value={name}>{name}</option>)}
            {error && <option disabled>List out of date: {error}</option>}
          </select>
        </span>
      )}
    />
  );
}
