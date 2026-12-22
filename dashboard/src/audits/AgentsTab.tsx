import { useState } from 'react';
import { Button } from '@weasel-js/ui/components/Button';
import { Icon } from '@weasel-js/ui/components/Icon';
import { Input } from '@weasel-js/ui/components/Input';
import { MenuButton } from '@weasel-js/ui/components/MenuButton';
import { SegmentedBar } from '@weasel-js/ui/components/Segmented';
import { Select } from '@weasel-js/ui/components/Select';
import { icon } from '@dash/icons.gen';
import { useTenantChoice } from '@dash/tenants/useTenants';
import { AGENT_STAGES, EFFORTS, HARNESSES, SOURCE_CHOICES } from './agentRows';
import { sourcesOf, useAgentsTable, type AgentCells, type AgentChoice, type AgentEdit, type ListedRow, type Scope } from './useAgentsTable';
import s from './AgentsTab.module.css';

const STAGES: ReadonlyMap<string, readonly [label: string, what: string]> = new Map<string, readonly [string, string]>([
  ['delve', ['Delve', "Who reviews each pass of a delve, one review a source; an area cut with `--sources` keeps its own."]],
  ...AGENT_STAGES.map(([stage, label, what]) => [stage, [label, what]] as const),
]);

const HARNESS_LABELS: Readonly<Record<string, string>> = { claude: 'Claude', codex: 'Codex' };
const nameOf = (harness: string) => HARNESS_LABELS[harness] ?? harness;
const harnessOptions = HARNESSES.map((h) => ({ value: h as string, label: nameOf(h) }));
const sourceOptions = SOURCE_CHOICES.map((c) => ({ value: c as string, label: c.split(',').map(nameOf).join(', then ') }));
const effortOptions = EFFORTS.map((e) => ({ value: e as string, label: e === '' ? 'Default' : e }));

const inWords = (row: AgentCells) => sourcesOf(row).map((r) => [nameOf(r.harness), r.model, r.effort].filter(Boolean).join(' ')).join(', ');

interface RowProps {
  readonly row: ListedRow;
  readonly scope: Scope;
  readonly differ: readonly string[];
  readonly readOnly: boolean;
  readonly edit: (what: AgentEdit, typed?: boolean) => void;
  readonly unset: (stage: string) => void;
  readonly go: (tenant: string) => void;
}

/** One stage's harness, model, and effort on a line, a second delve source's on another, and where the row comes from. */
function AgentRow({ row, scope, differ, readOnly, edit, unset, go }: RowProps) {
  const [label, what] = STAGES.get(row.stage) ?? [row.stage, ''];
  const own = scope !== null && row.stored;
  const { stage } = row;
  const sources = sourcesOf(row);
  const delve = 'sources' in row;
  const cells = (r: AgentChoice) => {
    const of = delve ? `${label} ${nameOf(r.harness)}` : label;
    const at = delve ? { stage, harness: r.harness } : { stage };
    return [
      <Input key={`${r.harness} model`} className={s.model} size="sm" aria-label={`${of} model`} placeholder="default" spellCheck={false} disabled={readOnly}
        value={r.model ?? ''} onChange={(model) => edit({ ...at, model }, true)} />,
      <Select key={`${r.harness} effort`} className={s.effort} size="sm" aria-label={`${of} effort`} options={effortOptions} disabled={readOnly}
        selectedKey={r.effort ?? ''} onSelectionChange={(effort) => edit({ ...at, effort })} />,
    ];
  };
  return (
    <div role="group" aria-label={label} className={s.row} data-stage={stage} data-scope={scope ?? 'all'} data-own={own} data-inherited={scope !== null && !own}>
      <span className={s.name} title={what}>{label}</span>
      {delve
        ? <Select className={s.harness} size="sm" aria-label="Delve sources" options={sourceOptions} disabled={readOnly} selectedKey={sources.map((r) => r.harness).join(',')} onSelectionChange={(list) => edit({ stage, sources: list })} />
        : <Select className={s.harness} size="sm" aria-label={`${label} harness`} options={harnessOptions} disabled={readOnly} selectedKey={sources[0]!.harness} onSelectionChange={(harness) => edit({ stage, harness })} />}
      {sources.flatMap(cells)}
      <span className={s.note}>
        {own && row.machine && (
          <>
            <span className={s.machine} title={`All repos run ${inWords(row.machine)}`}>all: {inWords(row.machine)}</span>
            <Button size="sm" variant="ghost" onClick={() => unset(stage)} aria-label={`${label}: follow all repos again`} title="Follow all repos again">
              <Icon name={icon('ui:reset')} size={14} />
            </Button>
          </>
        )}
        {differ.length > 0 && (
          <span>
            {differ.map((name, i) => <span key={name}>{i > 0 && ', '}<button type="button" className={s.link} onClick={() => go(name)}>{name}</button></span>)}
            {differ.length > 1 ? ' differ' : ' differs'}
          </span>
        )}
      </span>
    </div>
  );
}

const sayOf = (scope: Scope, rows: readonly ListedRow[]) => {
  if (scope === null) return 'What every repo runs, unless it overrides a stage.';
  const n = rows.filter((r) => r.stored).length;
  return n ? `${scope} overrides ${n} ${n === 1 ? 'stage' : 'stages'}; dashed rows follow all repos.` : `${scope} follows all repos on every stage. Editing a row overrides it.`;
};

/**
 * The Agents prefs tab (README "Agents"): which harness runs each stage of the pipeline, on which model and effort, for
 * every repository, or for one, whose own rows are marked among those it inherits. It opens on all repositories each
 * time, so changing one is always deliberate. A change of `resets` reads the table again (`resetMachineAgents`).
 */
export function AgentsTab({ resets = 0 }: { resets?: number }) {
  const [scope, setScope] = useState<Scope>(null);
  const { rows, tenants, readOnly, error, edit, unset } = useAgentsTable(scope, resets);
  const names = tenants.map((t) => t.name);
  const [shown] = useTenantChoice(names);
  const [picked, setPicked] = useState<string | null>(null);
  const repo = picked ?? shown;
  const go = (name: string) => {
    setPicked(name);
    setScope(name);
  };
  const others = names.filter((n) => n !== repo);
  return (
    <div className={s.tab}>
      <div className={s.head}>
        <p className={s.say}>{rows ? sayOf(scope, rows) : error ? '' : `Reading ${scope === null ? 'the table' : `${scope}'s rows`}…`}</p>
        {repo !== null && (
          <SegmentedBar
            aria-label="Whose agents" size="sm" value={scope === null ? 'all' : 'repo'} onChange={(v) => v && (v === 'all' ? setScope(null) : go(repo))}
            items={[{ value: 'all', label: 'All repos' }, {
              value: 'repo', label: repo,
              after: others.length > 0 && <MenuButton bare label="" aria-label="Another repo" items={others.map((n) => ({ value: n, label: n }))} onAction={go} />,
            }]}
          />
        )}
      </div>
      {error && <p role="alert" className={s.error}>{error}</p>}
      {rows && (
        <div className={s.table}>
          {rows.map((row) => (
            <AgentRow key={row.stage} row={row} scope={scope} readOnly={readOnly} edit={edit} unset={unset} go={go}
              differ={scope === null ? tenants.filter((t) => t.stages.includes(row.stage)).map((t) => t.name) : []} />
          ))}
        </div>
      )}
    </div>
  );
}
