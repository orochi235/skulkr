import { Disclosure } from '@weasel-js/ui/components/Disclosure';
import { InlineMarkdown } from '@weasel-js/ui/components/InlineMarkdown';
import { WhereRefs } from '@dash/areaFiles/WhereRefs';
import { FixStatusChip, FixSwatch, causeOf } from './FixShelf';
import { stateAt, type DefectStates, type ShelfStatus } from './fixStatus';
import { severityRank } from './format';
import type { FixCause, SaturationDefect } from './saturation.types';
import s from './CauseCells.module.css';

/** The most places a cause's row lists before counting the rest. */
const PLACES = 2;

/** A cause's row stood in for by one defect, so each column sorts and draws it as it does any other: the worst severity
 *  of `symptoms`, the most sightings, everyone who reported one, and the registry's word where all share its status. */
export const causeDefectOf = (cause: FixCause, symptoms: readonly SaturationDefect[]): SaturationDefect => {
  const worst = symptoms.reduce((a, d) => (severityRank(d.severity) > severityRank(a.severity) ? d : a));
  const sources = [...new Set(symptoms.flatMap((d) => d.sources))];
  const [first] = symptoms;
  const agreed = symptoms.every((d) => d.registry?.status === first!.registry?.status);
  const sha = symptoms.every((d) => d.registry?.sha === first!.registry?.sha) ? first!.registry?.sha ?? null : null;
  return {
    ...worst, id: cause.id, claim: causeOf(cause.why), sources,
    models: Object.fromEntries(sources.map((x) => [x, [...new Set(symptoms.flatMap((d) => d.models?.[x] ?? [x]))]])),
    onlyBy: symptoms.every((d) => d.onlyBy === first!.onlyBy) ? first!.onlyBy : null,
    sightings: Math.max(...symptoms.map((d) => d.sightings)),
    recurrent: symptoms.some((d) => d.recurrent),
    registry: agreed && first!.registry ? { ...first!.registry, sha } : null,
  };
};

/** Where a cause's symptoms stand, the most common first: `[tile, how many]`. */
export const causeTilesOf = (symptoms: readonly SaturationDefect[], states: DefectStates): (readonly [ShelfStatus, number])[] => {
  const tally = new Map<ShelfStatus, number>();
  for (const d of symptoms) {
    const { tile } = stateAt(states, d.id);
    // Of the cause itself, a symptom waiting on it is one to fix.
    const at = tile === 'symptom' ? 'to fix' : tile;
    tally.set(at, (tally.get(at) ?? 0) + 1);
  }
  return [...tally].sort((a, b) => b[1] - a[1]);
};

/** A cause's id behind the mark that opens its symptoms. */
export function CauseId({ cause, symptoms, states, open, onOpenChange }: {
  cause: FixCause; symptoms: readonly SaturationDefect[]; states: DefectStates; open: boolean; onOpenChange: (open: boolean) => void;
}) {
  return (
    <span className={s.id}>
      <Disclosure open={open} onOpenChange={onOpenChange} label={`${open ? 'Hide' : 'Show'} the ${symptoms.length} symptoms of ${cause.id}`} />
      <FixSwatch status={causeTilesOf(symptoms, states)[0]![0]} />{cause.id}
    </span>
  );
}

/** What a cause is, its ruling's directions to the fixer on hover, and how many symptoms it explains. */
export function CauseClaim({ cause, symptoms }: { cause: FixCause; symptoms: readonly SaturationDefect[] }) {
  return <span title={cause.why}><InlineMarkdown text={causeOf(cause.why)} /> <span className={s.count}>{symptoms.length} symptoms</span></span>;
}

/** The first places a cause's symptoms are at, and how many more there are. */
export function CauseWhere({ symptoms }: { symptoms: readonly SaturationDefect[] }) {
  const places = [...new Set(symptoms.map((d) => d.where))];
  const more = places.length - PLACES;
  return <>{places.slice(0, PLACES).map((w) => <WhereRefs key={w} text={w} titled={false} />)}{more > 0 && <span className={s.count}>and {more} more</span>}</>;
}

/** Where a cause's symptoms stand, each status once with how many are at it, where they differ. */
export function CauseStatus({ symptoms, states }: { symptoms: readonly SaturationDefect[]; states: DefectStates }) {
  const tiles = causeTilesOf(symptoms, states);
  return <span className={s.tiles}>{tiles.map(([tile, n]) => <span key={tile}>{tiles.length > 1 && `${n} `}<FixStatusChip status={tile} /></span>)}</span>;
}
