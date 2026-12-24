import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@weasel-js/ui/components/Button';
import { Icon } from '@weasel-js/ui/components/Icon';
import { Input } from '@weasel-js/ui/components/Input';
import { Tree, filterTree, treeBranchIds, type TreeNode } from '@weasel-js/ui/components/Tree';
import { areaSetOf, areaSetPickOf, groupPickOf } from './groupPick';
import { useQueueSelection } from './useQueueSelection';
import { PriorityMark } from './PriorityIcon';
import { usePointAt } from './pointAt';
import { estimate, usd } from './format';
import { icon } from '../icons.gen';
import { STAT_GLYPH, toneClassOf } from './HeaderStats';
import { ancestorIdsOf, ledgerTreeOf, type LedgerTreeNode } from './ledgerTree';
import type { ListedLedger } from './saturation.types';
import s from './LedgerList.module.css';

/** A row's label, pointing the map while hovered at its area, or a branch's at its whole frame; an area's
 *  priority icon follows its name, then a branch's count of areas within it, as a pill. */
const RowLabel = ({ id, label, area, leaf, within }: { id: string; label: string; area: string | null; leaf: boolean; within: number }) => (
  <span {...usePointAt(id)} {...(leaf ? { className: s.leaf } : {})}>
    {area !== null && <PriorityMark id={area} />}{label}{within > 0 && <span className={s.within}>{within}</span>}
  </span>
);

/** A figure column's head: its glyph in its tone, its word on hover. */
const HeadGlyph = ({ glyph, label, tone, className }: { glyph: Parameters<typeof icon>[0]; label: string; tone: Parameters<typeof toneClassOf>[0]; className: string }) => (
  <span className={`${className} ${toneClassOf(tone)}`} title={label}><Icon name={icon(glyph)} size={12} className={s.headGlyph} /></span>
);

const treeNodeOf = (n: LedgerTreeNode): TreeNode => ({
  id: n.id,
  label: <RowLabel id={n.children.length ? groupPickOf(n.id) : n.id} label={n.label} area={n.area ? n.id : null} leaf={!n.children.length} within={n.within} />,
  textValue: n.label,
  tooltip: n.ledgers === 0 ? `${n.id}: no ledger yet${n.within ? `, nor any of the ${n.within} areas within it` : ''}`
    : `${n.ledger ? n.id : `everything under ${n.id}`}: ${n.defects.toLocaleString()} defects (${n.open.toLocaleString()} open, ${n.fixed.toLocaleString()} closed), ${estimate(n.unseen, 0)} unseen, ${usd(n.costUsd)}`,
  trailing: (
    <span className={`${s.figures} ${s.values}${n.children.length ? '' : ` ${s.leaf}`}`}>
      <span className={`${s.open} ${toneClassOf('found')}`}>{n.ledgers === 0 ? '–' : (n.open ? n.open.toLocaleString() : '')}</span>
      <span className={s.unseen}>{estimate(n.unseen, 0)}</span>
      <span className={`${s.fixed} ${toneClassOf('fixed')}`}>{n.ledgers === 0 ? '–' : (n.fixed ? n.fixed.toLocaleString() : '')}</span>
    </span>
  ),
  ...(n.children.length ? { children: n.children.map(treeNodeOf) } : {}),
});

/** The branches to open to show what `picked` names: its row, or each area of a set picked together. */
const pathsTo = (tree: readonly LedgerTreeNode[], picked: string | null): string[] =>
  picked ? [...new Set((areaSetOf(picked)?.members ?? [picked]).flatMap((id) => ancestorIdsOf(tree, id)))] : [];

/** The rows drawn with `open` branches open, in order. */
const shownIds = (nodes: readonly TreeNode[], open: ReadonlySet<string>): string[] =>
  nodes.flatMap((n) => [n.id, ...(n.children && open.has(n.id) ? shownIds(n.children, open) : [])]);

/** Every area and ledger as a tree by area, filtered by name; picking one shows its defects, and Cmd or Shift picks
 *  several, in the page's one selection. */
export function LedgerList({ ledgers, areas, unscoured, picked, onPick }: {
  ledgers: readonly ListedLedger[];
  /** The partition's areas, each listed whether it has a ledger or not. */
  areas: readonly string[];
  /** Those no pass has read (`unscouredOf`), which the button beside the filter picks together. */
  unscoured: readonly string[];
  picked: string | null;
  onPick: (pick: string | null) => void;
}) {
  const [query, setQuery] = useState('');
  const tree = useMemo(() => ledgerTreeOf(ledgers, areas), [ledgers, areas]);
  const ids = useMemo(() => new Set([...ledgers.map((l) => l.id), ...areas]), [ledgers, areas]);
  const all = useMemo(() => tree.map(treeNodeOf), [tree]);
  const q = query.trim().toLowerCase();
  const nodes = useMemo(() => (q ? filterTree(all, (n) => n.id.toLowerCase().includes(q)) : all), [all, q]);
  const toScour = useMemo(() => (q ? unscoured.filter((id) => id.toLowerCase().includes(q)) : unscoured), [unscoured, q]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(pathsTo(tree, picked)));
  // A pick made elsewhere, on the map, opens the tree down to its row and brings it into view.
  useEffect(() => {
    if (!picked) return;
    setExpanded((open) => {
      const missing = pathsTo(tree, picked).filter((id) => !open.has(id));
      return missing.length ? new Set([...open, ...missing]) : open;
    });
  }, [picked, tree]);
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Several at once stay where they are: the first of them need not be the one just added.
    if (areaSetOf(picked)) return;
    scroll.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [picked, expanded]);
  const open = useMemo(() => (q ? new Set(treeBranchIds(nodes)) : expanded), [q, nodes, expanded]);
  const { ids: selected, press } = useQueueSelection({ picked, order: useMemo(() => shownIds(nodes, open).filter((id) => ids.has(id)), [nodes, open, ids]), onPick });
  return (
    <section className={s.list} aria-label="Ledgers">
      <div className={s.bar}>
        <Input
          type="search" size="sm" aria-label="Filter ledgers by area" placeholder="filter areas"
          value={query} onChange={setQuery} spellCheck={false} autoCapitalize="off"
        />
        <Button
          size="sm" variant="ghost" disabled={toScour.length === 0}
          title={toScour.length ? `Select the ${toScour.length}${q ? ' matching' : ''} areas no pass has read` : `No ${q ? 'matching ' : ''}area is unscoured`}
          onClick={() => onPick(toScour.length === 1 ? toScour[0]! : areaSetPickOf(`${toScour.length} unscoured areas`, toScour))}
        >
          Select unscoured
        </Button>
      </div>
      <div ref={scroll} className={s.scroll}>
        <div className={s.head} aria-hidden="true">
          <span>Area</span>
          <span className={s.figures}>
            <HeadGlyph glyph={STAT_GLYPH.open} label="Open" tone="found" className={s.open} />
            <span className={s.unseen}>Unseen</span>
            <HeadGlyph glyph={STAT_GLYPH.closed} label="Closed" tone="fixed" className={s.fixed} />
          </span>
        </div>
        <Tree
          aria-label="Ledgers by area" className={s.tree} nodes={nodes} empty="No ledger matches." guides pressFolds={false}
          expandedIds={open} onExpandedChange={q ? undefined : setExpanded}
          selectionMode="multiple" selectedIds={selected}
          onAction={(id, mods) => { if (ids.has(id)) press(id, mods); }}
        />
      </div>
    </section>
  );
}
