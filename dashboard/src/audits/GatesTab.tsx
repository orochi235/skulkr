import { useState } from 'react';
import { Button } from '@weasel-js/ui/components/Button';
import { Icon } from '@weasel-js/ui/components/Icon';
import { NumberField } from '@weasel-js/ui/components/NumberField';
import { Switch } from '@weasel-js/ui/components/Switch';
import { icon } from '@dash/icons.gen';
import { ScopeSwitch, type Scope } from './ScopeSwitch';
import { useGatesTable, type GateCells, type GateRow } from './useGatesTable';
import s from './GatesTab.module.css';

interface Spec { readonly label: string; readonly what: string; readonly before: string; readonly after?: string; readonly min: number; readonly max: number; readonly step: number }

/** Each row's words and field. A field rounds what it shows to a step from its least, so each step is fine enough for any
 *  value likely set by hand. */
const SPECS: Readonly<Record<string, Spec>> = {
  unseen: { label: 'Unseen', what: "Stop once fewer defects than this are estimated unseen per thousand lines (under one where an area's lines are not known).", before: 'under', after: 'per 1,000 lines', min: 0.05, max: 20, step: 0.05 },
  new: { label: 'Next new', what: "Stop once the next pass's chance of a new finding falls under this.", before: 'under', after: '%', min: 1, max: 99, step: 1 },
  price: { label: 'Price', what: 'Stop once the next defect would cost more than this.', before: 'over', after: '× the going rate', min: 0.05, max: 50, step: 0.05 },
  yield: { label: 'Next yield', what: 'Stop once the next pass is expected to find fewer new defects than this.', before: 'under', after: 'new defects', min: 0.05, max: 20, step: 0.05 },
  found: { label: 'Found share', what: 'Stop once this share of the defects the area is estimated to hold has been found.', before: 'at least', after: '%', min: 1, max: 99, step: 1 },
  seen: { label: 'Spot fix pause', what: 'Pause a delve for a spot fix once one defect has been found this many times.', before: 'after', after: 'times found', min: 1, max: 50, step: 1 },
  need: { label: 'Gates that must trip', what: 'A delve stops once this many of the gates switched on trip together, never more than are on. The spot fix pause stops it by itself.', before: '', min: 1, max: 5, step: 1 },
  min: { label: 'Passes before any gate', what: "No gate stops a delve before its ledger holds this many passes.", before: '', min: 0, max: 40, step: 1 },
  perDelve: { label: 'Passes every delve runs', what: 'No gate stops a delve before it has run this many passes of its own; the most passes, a dollar cap and a spot fix pause still can.', before: '', min: 0, max: 40, step: 1 },
  max: { label: 'Most passes', what: 'A delve stops at this many passes whatever its gates say.', before: '', min: 1, max: 200, step: 1 },
};

const isPercent = (row: string) => row === 'new' || row === 'found';
const isDollars = (row: string, at: GateCells['at']) => row === 'price' && typeof at === 'number';
const numberOf = (row: string, at: GateCells['at']) => (typeof at === 'object' ? at.times : isPercent(row) ? Math.round(at * 100) : at);
/** A typed number as the server takes it: a share for a percent, a multiple for the price. */
const sentAs = (row: string, n: number) => (isPercent(row) ? `${n / 100}` : row === 'price' ? `${n}x` : `${n}`);
const inWords = (row: string, { on, at }: GateCells) =>
  [on === undefined ? '' : on ? 'on,' : 'off,', isDollars(row, at) ? `$${numberOf(row, at)}` : `${numberOf(row, at)}${isPercent(row) ? '%' : row === 'price' ? '×' : ''}`].filter(Boolean).join(' ');

interface RowProps {
  readonly row: GateRow;
  readonly scope: Scope;
  readonly differ: readonly string[];
  readonly readOnly: boolean;
  readonly edit: (row: string, value: string) => void;
  readonly unset: (row: string) => void;
  readonly go: (tenant: string) => void;
}

/** One gate's switch and threshold, or a count, on a line, and where the row comes from. */
function Row({ row, scope, differ, readOnly, edit, unset, go }: RowProps) {
  const spec = SPECS[row.row];
  if (!spec) return null;
  const own = scope !== null && row.stored;
  const { label, what, min, max, step } = spec;
  const value = numberOf(row.row, row.at);
  return (
    <div role="group" aria-label={label} className={s.row} data-gate={row.row} data-scope={scope ?? 'all'} data-own={own} data-inherited={scope !== null && !own} data-off={row.on === false}>
      <span className={s.switch}>
        {row.on !== undefined && <Switch aria-label={`${label} on`} isSelected={row.on} disabled={readOnly} onChange={(on) => edit(row.row, on ? 'on' : 'off')} />}
      </span>
      <span className={s.name} title={what}>{label}</span>
      <span className={s.before}>{spec.before}</span>
      {/* A limit in dollars shows as it is; typing over it sets a multiple of the going rate. */}
      <NumberField className={s.value} aria-label={`${label} value`} width="fit" minValue={min} maxValue={max} step={step} disabled={readOnly}
        value={value} onChange={(n) => { if (Number.isFinite(n) && n !== value) edit(row.row, sentAs(row.row, n)); }} />
      <span className={s.after}>{isDollars(row.row, row.at) ? 'dollars' : spec.after}</span>
      <span className={s.note}>
        {own && row.machine && (
          <>
            <span title="What all repos follow">all: {inWords(row.row, row.machine)}</span>
            <Button size="sm" variant="ghost" onClick={() => unset(row.row)} aria-label={`${label}: follow all repos again`} title="Follow all repos again">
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

const sayOf = (scope: Scope, rows: readonly GateRow[]) => {
  if (scope === null) return 'What stops a delve in every repo, unless it overrides a row.';
  const n = rows.filter((r) => r.stored).length;
  return n ? `${scope} overrides ${n} ${n === 1 ? 'row' : 'rows'}; dashed rows follow all repos.` : `${scope} follows all repos on every row. Editing a row overrides it.`;
};

/**
 * The Stop gates prefs tab (README "Stop gates"): what stops a delve, for every repository, or for one, whose own rows are
 * marked among those it inherits, as the Agents tab does. A change of `resets` reads the table again.
 */
export function GatesTab({ resets = 0 }: { resets?: number }) {
  // All repositories each time it opens, so changing one is always deliberate.
  const [scope, setScope] = useState<Scope>(null);
  const { rows, tenants, readOnly, error, edit, unset } = useGatesTable(scope, resets);
  return (
    <div className={s.tab}>
      <div className={s.head}>
        <p className={s.say}>{rows ? sayOf(scope, rows) : error ? '' : `Reading ${scope === null ? 'the table' : `${scope}'s rows`}…`}</p>
        <ScopeSwitch label="Whose gates" names={tenants.map((t) => t.name)} scope={scope} onScope={setScope} />
      </div>
      {error && <p role="alert" className={s.error}>{error}</p>}
      {rows && (
        <div className={s.table}>
          {rows.map((row) => (
            <Row key={row.row} row={row} scope={scope} readOnly={readOnly} edit={edit} unset={unset} go={setScope}
              differ={scope === null ? tenants.filter((t) => t.rows.includes(row.row)).map((t) => t.name) : []} />
          ))}
        </div>
      )}
    </div>
  );
}
