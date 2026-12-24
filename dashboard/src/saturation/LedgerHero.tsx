import type { ReactNode } from 'react';
import { QuantityText } from '@weasel-js/ui/components/QuantityText';
import { Focusable, Tooltip, TooltipTrigger } from '@weasel-js/ui/components/Tooltip';
import { hollowTile, tileClassOf } from './FixShelf';
import { heroCountsOf } from './fixStatus';
import { estimate, percent, usd, usdDigits, WHOLE_PERCENT } from './format';
import type { SaturationLedger } from './saturation.types';
import s from './LedgerHero.module.css';

/** A figure: its word, its value, a tone class, and a note shown in a tooltip over its word. */
export type Stat = readonly [label: string, value: ReactNode, tone?: string, tip?: string];

/** The tones a figure can take beyond plain: an estimate (sky blue), or a light one. */
export const STAT_TONE = { estimate: s.estimate!, light: s.light! } as const;

/** The tone of a count the fix shelf colors too: its tile's color as a bar over it, an open one where the shelf draws
 *  the tile hollow (`hollowTile`). */
export const shelfToneOf = (status: Parameters<typeof tileClassOf>[0]): string => `${s.tiled} ${tileClassOf(status)}${hollowTile(status) ? ` ${s.hollow}` : ''}`;

const PER_KLOC_TIP = 'Dollars per defect per thousand lines: the price of a defect times the area\'s lines over 1,000.';

const OPENING_TIP = 'The opening price: what a new defect cost over the first passes of every delved area. This area\'s own price starts at its second pass.';

/** A ledger's next defect's price in tone `tone`, amber once it passes the limit a delve stops at; both are in the
 *  ledger's `priceBy` unit, named in the word under `kloc`. Under two passes it is the opening price, set lighter. */
export const nextDefectStatOf = (ledger: SaturationLedger, tone: string): Stat => {
  const kloc = ledger.priceBy === 'kloc';
  const word = kloc ? 'next defect/kloc' : 'next defect';
  if (ledger.occasions < 2 && ledger.openingUsd != null) {
    return [word, heroUsdOf(ledger.openingUsd), `${tone} ${s.opening}`, kloc ? `${OPENING_TIP} ${PER_KLOC_TIP}` : OPENING_TIP];
  }
  const over = ledger.nextUsd !== null && ledger.nextUsd > ledger.limit.usd;
  const what = `The estimated cost of finding the next new defect: the last five passes' average cost over the new defects the next pass should find. A delve stops once this is over its limit, ${usd(ledger.limit.usd)}.`;
  return [word, heroUsdOf(ledger.nextUsd), over ? `${tone} ${s.over}` : tone, kloc ? `${what} ${PER_KLOC_TIP}` : what];
};

/** `tone`, in amber where `past` says the figure has crossed the threshold a delve stops at. */
const toneAt = (tone: string | undefined, past: boolean): string | undefined => (past ? `${tone ?? ''} ${s.over}` : tone);

/** The estimate of a ledger's defects no pass has found yet, rounded, in the estimate's tone; amber once the unseen
 *  per thousand lines is under the stop rule's, or under one where the lines are unknown. */
export const leftStatOf = (ledger: SaturationLedger): Stat => {
  const stop = ledger.stops?.unseenPerKloc;
  const past = ledger.unseenPerKloc !== null && stop != null ? ledger.unseenPerKloc < stop : ledger.unseen !== null && ledger.unseen < 1;
  const what = 'The estimated number of defects in the area that no pass has found yet.';
  const tip = stop != null ? `${what} A delve stops once under ${stop} per thousand lines is left unseen.` : what;
  return ['left', ledger.unseen === null ? '–' : String(Math.round(ledger.unseen)), toneAt(s.estimate, past), tip];
};

/** A dollar figure as a hero figure: to the cent, its `$` hung out of flow before the digits, as `heroPercentOf` hangs
 *  a `%` after them. */
export const heroUsdOf = (n: number | null): ReactNode =>
  n === null ? '–' : <span className={s.usd} aria-label={usd(n)}><span data-part="currencySign" aria-hidden>$</span>{usdDigits(n)}</span>;

/** A chance as a hero figure: in whole percent, its `%` hung out of flow so the digits alone take the cell. */
const heroPercentOf = (n: number | null): ReactNode => (n === null ? '–' : <QuantityText value={n} display={WHOLE_PERCENT} hang />);

/** Whether a ledger's chance of a new finding next pass is under the stop rule's. */
export const nextNewPastOf = (ledger: Pick<SaturationLedger, 'nextNew' | 'stops'>): boolean => {
  const stop = ledger.stops?.nextNew;
  return ledger.nextNew !== null && stop != null && ledger.nextNew < stop;
};

/** The classes that color a ledger's next-new chance outside the hero (the delve queue's Chance) as the hero does: sky
 *  blue, amber once under the stop rule's. */
export const nextNewFigureClassOf = (ledger: Pick<SaturationLedger, 'nextNew' | 'stops'>): string =>
  `${s.figure} ${toneAt(s.estimate, nextNewPastOf(ledger))}`;

/** The chance the next pass finds something new, in tone `tone`, label and figure set at its start; amber once it is
 *  under the stop rule's. */
export const nextNewStatOf = (ledger: SaturationLedger, tone: string): Stat => {
  const stop = ledger.stops?.nextNew;
  const what = 'The estimated share of the next pass\'s findings that are defects no pass has found yet: not the chance it finds any.';
  return ['next new', heroPercentOf(ledger.nextNew), `${toneAt(tone, nextNewPastOf(ledger))} ${s.start}`, stop != null ? `${what} A delve stops once this is under ${percent(stop)}.` : what];
};

/** The new defects the next pass should find, to one decimal, in tone `tone`. */
export const nextYieldStatOf = (ledger: SaturationLedger, tone: string): Stat => [
  'next yield', estimate(ledger.nextYield ?? null), tone,
  "The new defects the next pass should find: the average of the last three passes', with the project's usual start counted as one pass more. It can be over Left, which is worked out from how much the passes overlap and tends to run low.",
];

/** The pass under way in a live delve, amber at the last one its `max` allows. */
/** The pass a delve on `ledger` is on, numbered as its stop rule counts: from its code's last move (`own`). */
export const passUnderWayOf = (ledger: Pick<SaturationLedger, 'occasions' | 'own'>): number => (ledger.own ?? ledger.occasions) + 1;

export const passStatOf = (ledger: SaturationLedger, max: number | null): Stat => {
  const cap = max ?? ledger.stops?.max ?? null;
  const pass = passUnderWayOf(ledger);
  const moved = ledger.own !== undefined && ledger.own < ledger.occasions ? ` Counted from its code's last change; ${ledger.occasions} passes in all.`
    : ledger.own !== undefined && ledger.own > ledger.occasions ? ` Counting ${ledger.own - ledger.occasions} passes it inherited${ledger.carriedFrom ? ` from ${ledger.carriedFrom}` : ''}.` : '';
  return ['pass', String(pass), toneAt(undefined, cap !== null && pass >= cap), `${cap ? `The pass under way. A delve stops after pass ${cap}.` : 'The pass under way.'}${moved}`];
};

/** The per-defect limit a ledger's delve stops at, in tone `tone`, its unit named as `nextDefectStatOf` names it. */
export const limitStatOf = (ledger: SaturationLedger, tone?: string): Stat =>
  [ledger.priceBy === 'kloc' ? 'limit/kloc' : 'limit', heroUsdOf(ledger.limit.usd), tone ? `${tone} ${s.normal}` : s.normal, limitTipOf(ledger)];

/** The going rate the per-defect limit is a multiple of, the average a delve now pays to find a defect, as the top bar
 *  gives it: `$0.54 per defect`, or the range where ledgers differ; null where no limit is a multiple of it. */
export const goingTextOf = (ledgers: readonly Pick<SaturationLedger, 'limit' | 'priceBy'>[]): string | null => {
  const going = ledgers.filter((l) => l.limit.goingUsd != null);
  const usds = going.map((l) => l.limit.goingUsd!);
  if (!usds.length) return null;
  const unit = `per defect${going[0]!.priceBy === 'kloc' ? '/kloc' : ''}`;
  const lo = Math.min(...usds), hi = Math.max(...usds);
  return lo === hi ? `${usd(lo)} ${unit}` : `${usd(lo)}–${usd(hi)} ${unit}`;
};

/** What the per-defect limit is, for its tooltip. */
export const limitTipOf = (ledger: Pick<SaturationLedger, 'priceBy'>): string => (ledger.priceBy === 'kloc' ? `${LIMIT_TIP} ${PER_KLOC_TIP}` : LIMIT_TIP);

const LIMIT_TIP = 'The most a new defect may cost: a delve stops once its next defect is estimated to cost more.';

/** A row of headline figures, each big over its word. An estimate is set apart by its type (`.estimate`), not a sign
 *  before it. */
export function StatRow({ label, stats }: { label: string; stats: readonly Stat[] }) {
  return (
    <dl className={s.row} aria-label={label}>
      {stats.map(([word, value, tone, tip]) => (
        <div key={word} className={tone ? `${s.stat} ${tone}` : s.stat}>
          <dt className={s.label}>
            {tip ? (
              <TooltipTrigger>
                <Focusable><span className={s.tipped} role="button" tabIndex={0}>{word}</span></Focusable>
                <Tooltip placement="top">{tip}</Tooltip>
              </TooltipTrigger>
            ) : word}
          </dt>
          <dd className={s.value} title={tone?.split(' ').includes(s.estimate!) ? 'an estimate' : undefined}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What closed a ledger's closed defects, most first: `4 ruled fixed, 1 dismissed`. */
export const closedByText = (by: Readonly<Record<string, number>>): string =>
  Object.entries(by).sort(([, a], [, b]) => b - a).map(([why, k]) => `${k} ${why === 'registry' ? 'by the registry' : why}`).join(', ');

/** A ledger's headline figures: its passes and defect counts, and under them what a next pass looks like. */
export function LedgerHero({ ledger, delvePasses = 0 }: {
  ledger: SaturationLedger;
  /** The passes the delve live on it has landed (`liveDelvePassesOf`), shown beside every pass's count when over 0. */
  delvePasses?: number;
}) {
  const c = heroCountsOf(ledger);
  // A set-aside ledger is served no states: its defects count in its successor's.
  const n = (k: number) => (ledger.tally ? String(k) : '–');
  const tipped = (word: string, value: string, tone: string, tip: string | null): Stat => (tip ? [word, value, tone, tip] : [word, value, tone]);
  const counts: Stat[] = [
    ['passes', String(ledger.occasions), undefined, 'Passes over the area in all.'],
    ...(delvePasses > 0 ? [['this delve', String(delvePasses), undefined, 'Passes the live delve has landed, counting those before a spot fix it paused for.'] as Stat] : []),
    ['found', String(c.found)],
    tipped('open', n(c.open), shelfToneOf('waiting'), ledger.tally ? (c.folded ? `${c.open + c.folded} open defects, those of one cause counted once: one fix is to close them.` : null) : 'Set aside: its defects count in the ledger that took its place.'),
    ['questions', n(c.questions), `${s.tiled} ${s.held}`, 'Of the open defects, those waiting on a ruling: a fix run\'s question, or a design-sized one set aside to ask (`skulkr scour rule`).'],
    ...(c.fixing ? [['fixing', String(c.fixing), shelfToneOf('fixing'), 'Defects out in a live fix run.'] as Stat] : []),
    ...(c.unlanded ? [['fixing', String(c.unlanded), shelfToneOf('merging'), 'Defects fixed on a verified branch whose run has not landed yet.'] as Stat] : []),
    tipped('closed', n(c.closed), shelfToneOf('fixed'), c.closed ? `Every closed defect: ${closedByText(c.closedBy)}.` : null),
  ];
  const outlook: Stat[] = [
    leftStatOf(ledger),
    nextNewStatOf(ledger, s.estimate!),
    nextYieldStatOf(ledger, s.estimate!),
    nextDefectStatOf(ledger, s.estimate!),
    limitStatOf(ledger),
  ];
  return (
    <div className={s.hero}>
      <StatRow label="Defects at a glance" stats={counts} />
      <StatRow label="Outlook" stats={outlook} />
    </div>
  );
}
