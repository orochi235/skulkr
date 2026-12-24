import { useState } from 'react';
import { Button } from '@weasel-js/ui/components/Button';
import { Icon } from '@weasel-js/ui/components/Icon';
import { Input } from '@weasel-js/ui/components/Input';
import { MenuButton } from '@weasel-js/ui/components/MenuButton';
import { Select } from '@weasel-js/ui/components/Select';
import { icon } from '@dash/icons.gen';
import { AGENT_DEFAULTS, AGENT_STAGES, EFFORTS, HARNESSES, SOURCE_CHOICES } from './agentRows';
import { ScopeSwitch, type Scope } from './ScopeSwitch';
import { INHERIT, followedOf, isFollowing, sourcesOf, useAgentsTable, type AgentCells, type AgentChoice, type AgentEdit, type ListedRow } from './useAgentsTable';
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

/** What a cell that follows the table behind it is called: a repository's follow the row every repo runs, and that row's
 *  the built-in one. */
const followWord = (scope: Scope) => (scope === null ? 'Built in' : 'Project default');

/** The option that hands a cell back to the table behind it, `value` what it runs as then. The list reads `Project default
 *  medium`; a trigger holding it shows the value alone, muted (`.follow`). */
const followOption = (scope: Scope, value: string) => ({
  value: INHERIT, textValue: `${followWord(scope)}: ${value}`,
  label: <span className={s.follow}><span className={s.word}>{followWord(scope)}</span> <span className={s.followed}>{value}</span></span>,
});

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
  const behind = row.machine ?? (AGENT_DEFAULTS as Readonly<Record<string, AgentCells>>)[stage];
  const behindSources = behind ? sourcesOf(behind) : [];
  const pickHarness = (field: 'harness' | 'sources') => (to: string) => (to === INHERIT ? row.stored && unset(stage) : edit({ stage, [field]: to }));
  const cells = (r: AgentChoice) => {
    const of = delve ? `${label} ${nameOf(r.harness)}` : label;
    const at = delve ? { stage, harness: r.harness } : { stage };
    const follows = { model: isFollowing(r, 'model'), effort: isFollowing(r, 'effort') };
    const followed = { model: followedOf(r, 'model') ?? 'default', effort: followedOf(r, 'effort') ?? 'default' };
    /** Picking what the cell already is changes nothing: it would make an inherited row the repository's own. */
    const pick = (field: 'model' | 'effort') => (to: string) => { if (to !== INHERIT || !follows[field]) edit({ ...at, [field]: to }); };
    return [
      <Input key={`${r.harness} model`} className={`${s.model} ${follows.model ? s.follows : ''}`} size="sm" aria-label={`${of} model`} placeholder="default" spellCheck={false} disabled={readOnly}
        value={r.model ?? ''} onChange={(model) => edit({ ...at, model }, true)}
        trailingAdornment={(
          <MenuButton bare label="" aria-label={`${of} model choices`} disabled={readOnly} onAction={pick('model')} items={[
            { value: INHERIT, label: followWord(scope), description: followed.model, checked: follows.model },
            { value: '', label: `${nameOf(r.harness)}'s own default`, checked: !follows.model && r.model === null },
          ]} />
        )} />,
      <Select key={`${r.harness} effort`} className={s.effort} size="sm" aria-label={`${of} effort`} options={[followOption(scope, followed.effort), ...effortOptions]} disabled={readOnly}
        selectedKey={follows.effort ? INHERIT : r.effort ?? ''} onSelectionChange={pick('effort')} />,
    ];
  };
  return (
    <div role="group" aria-label={label} className={s.row} data-stage={stage} data-scope={scope ?? 'all'} data-own={own} data-inherited={scope !== null && !own}>
      <span className={s.name} title={what}>{label}</span>
      {delve
        ? <Select className={s.harness} size="sm" aria-label="Delve sources" options={[followOption(scope, behindSources.map((r) => nameOf(r.harness)).join(', then ')), ...sourceOptions]} disabled={readOnly} selectedKey={row.stored ? sources.map((r) => r.harness).join(',') : INHERIT} onSelectionChange={pickHarness('sources')} />
        : <Select className={s.harness} size="sm" aria-label={`${label} harness`} options={[followOption(scope, nameOf(behindSources[0]?.harness ?? '')), ...harnessOptions]} disabled={readOnly} selectedKey={row.stored ? sources[0]!.harness : INHERIT} onSelectionChange={pickHarness('harness')} />}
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
  return n ? `${scope} overrides ${n} ${n === 1 ? 'stage' : 'stages'}; dashed rows and gray cells follow all repos.` : `${scope} follows all repos on every stage. Editing a cell overrides it.`;
};

/**
 * The Agents prefs tab (README "Agents"): which harness runs each stage of the pipeline, on which model and effort, for
 * every repository, or for one, whose own rows are marked among those it inherits. Each cell can be handed back to the
 * table behind it: `Project default` in a repository's scope, `Built in` in every repository's. It opens on all repositories each
 * time, so changing one is always deliberate. A change of `resets` reads the table again (`resetMachineAgents`).
 */
export function AgentsTab({ resets = 0 }: { resets?: number }) {
  const [scope, setScope] = useState<Scope>(null);
  const { rows, tenants, readOnly, error, edit, unset } = useAgentsTable(scope, resets);
  const names = tenants.map((t) => t.name);
  return (
    <div className={s.tab}>
      <div className={s.head}>
        <p className={s.say}>{rows ? sayOf(scope, rows) : error ? '' : `Reading ${scope === null ? 'the table' : `${scope}'s rows`}…`}</p>
        <ScopeSwitch label="Whose agents" names={names} scope={scope} onScope={setScope} />
      </div>
      {error && <p role="alert" className={s.error}>{error}</p>}
      {rows && (
        <div className={s.table}>
          {rows.map((row) => (
            <AgentRow key={row.stage} row={row} scope={scope} readOnly={readOnly} edit={edit} unset={unset} go={setScope}
              differ={scope === null ? tenants.filter((t) => t.stages.includes(row.stage)).map((t) => t.name) : []} />
          ))}
        </div>
      )}
    </div>
  );
}
