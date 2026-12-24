import type { ReactNode } from 'react';
import { AreaFilesPanel } from '@dash/areaFiles/AreaFilesPanel';
import type { AuditArea } from '@dash/audits/skulkrMap.types';
import { areasMark } from './areaMenu';
import { AreaName } from './areaNames';
import { estimate, linesText } from './format';
import { FactList, type Fact } from './LedgerFacts';
import type { ScourSubarea } from './saturation.types';
import s from './LedgerDetail.module.css';
import f from './LedgerFacts.module.css';
import u from './UnscouredArea.module.css';

/** What the page knows of an area no delve has read: its cut, its lines, its place in the delve queue, and what rounds
 *  said of it (a subarea's rounds are its parent's, since rounds read the partition). */
export interface UnscouredInfo {
  readonly id: string;
  readonly files: number | null;
  /** Its lines of code, or every line from an older service. */
  readonly lines: number | null;
  readonly code: boolean;
  /** Its arm's target lines, null for a control; undefined when the service sent none. */
  readonly target: number | null | undefined;
  /** Its parent and its parent's parts, in order, for a subarea. */
  readonly parent: string | null;
  readonly parts: readonly string[];
  readonly queue: readonly string[];
  readonly planned: number;
  /** The partition area rounds audit: itself, or a subarea's parent. */
  readonly rounds: AuditArea | null;
}

/** `info` gathered from the Scour page's payload and the audit map. */
export const unscouredInfoOf = (id: string, subareas: readonly ScourSubarea[], areaLines: Readonly<Record<string, number>>, areaTargets: Readonly<Record<string, number | null>>, queue: readonly string[], planned: number, mapAreas: readonly AuditArea[], areaCode: Readonly<Record<string, number>> = {}): UnscouredInfo => {
  const sub = subareas.find((p) => p.id === id) ?? null;
  const parent = sub?.parent ?? null;
  const rounds = mapAreas.find((a) => a.id === (parent ?? id)) ?? null;
  return {
    id,
    files: sub?.files ?? rounds?.files ?? null,
    lines: areaCode[id] ?? areaLines[id] ?? null,
    code: id in areaCode,
    target: id in areaTargets ? areaTargets[id] : undefined,
    parent,
    parts: parent ? subareas.filter((p) => p.parent === parent).map((p) => p.id) : [],
    queue,
    planned,
    rounds,
  };
};

const targetText = (target: number | null): string => (target === null ? 'none (control)' : linesText(target));

/** Where the area stands in the delve queue: in the live run's plan, its place, or out of it. */
export const delveQueueText = (id: string, queue: readonly string[], planned: number): string => {
  const at = queue.indexOf(id);
  if (at < 0) return 'not queued';
  return at < planned ? `planned in the live run (${at + 1} of ${planned})` : `${(at - planned + 1).toLocaleString()} of ${(queue.length - planned).toLocaleString()}`;
};

/** Its scope: files, lines, the arm's target, and how scour cut it. */
export const unscouredScopeOf = (info: UnscouredInfo): readonly Fact[] => [
  ['files', info.files ?? '–'],
  [info.code ? 'code lines' : 'lines', linesText(info.lines)],
  ...(info.target !== undefined ? [['target', targetText(info.target)] as Fact] : []),
  ['cut', info.parent ? `part ${info.parts.indexOf(info.id) + 1} of ${info.parts.length}` : info.target === undefined ? '–' : 'whole'],
  ...(info.parent ? [['parent', info.parent] as Fact] : []),
];

/** Where scour stands on it: its delve queue place, and its tier where not normal. */
export const unscouredScourOf = (info: UnscouredInfo): readonly Fact[] => {
  const tier = info.rounds?.tier ?? (info.rounds?.priority ? `priority ${info.rounds.priority}` : undefined);
  return [
    ['delve queue', delveQueueText(info.id, info.queue, info.planned)],
    ...(tier ? [['tier', tier] as Fact] : []),
  ];
};

/** What rounds said of its partition area: passes, the last that read most of it, what that left, and what changed since. */
export const unscouredRoundsOf = (area: AuditArea): readonly Fact[] => {
  const last = area.last ?? null;
  const left = last ? last.leftCorrected ?? last.left : null;
  return [
    ['passes', area.passes.length],
    ['last', last ? `round ${last.round}${last.date ? `, ${last.date}` : ''}` : 'never audited'],
    ...(last ? [...(last.distinct !== undefined ? [['found', estimate(last.distinct)] as Fact] : []), ['left', estimate(left), true] as Fact] : []),
    ['changed since', linesText(area.staleLines ?? 0)],
    ['open findings', area.openFindings ?? 0],
  ];
};

/** The detail panel for an area with no scour ledger: what scour and rounds already know of it, and `actions`. */
export function UnscouredArea({ info, places, actions, tag }: { info: UnscouredInfo; places?: ReactNode; actions?: ReactNode; tag?: ReactNode }) {
  return (
    <section className={s.detail} aria-label={`${info.id}, not delved yet`} {...areasMark([info.id])}>
      <header className={`${s.head} ${u.body}`}>
        <div className={s.titleRow}><h2 className={s.title}><AreaName id={info.id} /></h2>{tag}{places}<span className={s.end}>{actions}</span></div>
        <p className={f.status}>Not delved yet: no scour ledger.</p>
        <div className={`${f.facts} ${f.groups}`}>
          <FactList title="Scope" facts={unscouredScopeOf(info)} />
          <FactList title="Scour" facts={unscouredScourOf(info)} />
          {info.rounds && <FactList title={info.parent ? `Rounds · ${info.parent}` : 'Rounds'} facts={unscouredRoundsOf(info.rounds)} />}
        </div>
      </header>
      <AreaFilesPanel id={info.id} />
    </section>
  );
}
