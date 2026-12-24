import { useState } from 'react';
import { MenuButton } from '@weasel-js/ui/components/MenuButton';
import { SegmentedBar } from '@weasel-js/ui/components/Segmented';
import { useTenantChoice } from '@dash/tenants/useTenants';

/** Whose table a prefs tab shows: a repository's by name, or null for the machine's, which every repository follows. */
export type Scope = string | null;

interface Props {
  /** What the switch picks, for a screen reader. */
  readonly label: string;
  /** The repositories there are. */
  readonly names: readonly string[];
  readonly scope: Scope;
  readonly onScope: (scope: Scope) => void;
}

/** The switch between all repositories and one, with a menu of the others: the one offered is the last shown, else the
 *  page's own. Nothing where there is no repository. */
export function ScopeSwitch({ label, names, scope, onScope }: Props) {
  const [shown] = useTenantChoice(names);
  const [last, setLast] = useState(scope);
  if (scope !== null && scope !== last) setLast(scope);
  const repo = scope ?? last ?? shown;
  if (repo === null) return null;
  const others = names.filter((n) => n !== repo);
  return (
    <SegmentedBar
      aria-label={label} size="sm" value={scope === null ? 'all' : 'repo'} onChange={(v) => v && onScope(v === 'all' ? null : repo)}
      items={[{ value: 'all', label: 'All repos' }, {
        value: 'repo', label: repo,
        after: others.length > 0 && <MenuButton bare label="" aria-label="Another repo" items={others.map((n) => ({ value: n, label: n }))} onAction={onScope} />,
      }]}
    />
  );
}
