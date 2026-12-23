import { useMemo } from 'react';
import { Tree, treeBranchIds, type TreeNode } from '@weasel-js/ui/components/Tree';
import { useAreaFilesUrl } from './areaFilesContext';
import { useOpenFile } from './useOpenFile';
import { fileTreeOf, type FileTreeNode } from './fileTree';
import { commonDirOf, useAreaFiles } from './useAreaFiles';
import s from './AreaFilesPanel.module.css';

const linesText = (n: number | null) => (n === null ? '–' : n.toLocaleString('en-US'));

/** `n` as a tree row; a file is marked as opening in the editor where `opens`. */
const treeNodeOf = (n: FileTreeNode, opens: boolean): TreeNode => ({
  id: n.id,
  label: <span className={s.name}>{n.name}</span>,
  textValue: n.name,
  trailing: <span className={s.lines}>{linesText(n.lines)}</span>,
  ...(n.children ? { children: n.children.map((c) => treeNodeOf(c, opens)) }
    : opens ? { tooltip: `${n.id} — open in the editor`, className: s.opens } : { tooltip: n.id }),
});

/** Area `id`'s files at `main`, as a tree of their directories with the lines of code each holds, scrolling on its own; a file
 *  activated opens in the editor. Nothing where the page cannot read files, as a snapshot. */
export function AreaFilesPanel({ id }: { id: string }) {
  const urlOf = useAreaFilesUrl();
  const { open: openFile, failed } = useOpenFile();
  const state = useAreaFiles(urlOf ? urlOf(id) : null);
  const files = state.status === 'ready' ? state.files : null;
  const dir = files ? commonDirOf(files) : '';
  const nodes = useMemo(() => (state.status === 'ready' ? fileTreeOf(state.files, state.lines, dir).map((n) => treeNodeOf(n, !!openFile)) : []), [state, dir, openFile]);
  const total = state.status === 'ready' ? state.files.reduce((n, f) => n + (state.lines[f] ?? 0), 0) : 0;
  if (!urlOf) return null;
  const open = (path: string) => { if (!path.endsWith('/')) openFile?.(path); };
  return (
    <section className={s.panel} aria-label={`${id}, its files`}>
      <header className={s.head}>
        <h3 className={s.title}>Files</h3>
        {files && <span className={s.count}>{files.length.toLocaleString('en-US')} · {total.toLocaleString('en-US')} lines of code</span>}
      </header>
      {dir && <p className={s.dir} title={dir}>{dir}</p>}
      {failed && <p className={s.note} role="alert">{failed}</p>}
      <div className={s.scroll}>
        {state.status === 'loading' && <p className={s.note}>Reading its files…</p>}
        {state.status === 'failed' && <p className={s.note}>Couldn&apos;t read its files: {state.error}</p>}
        {state.status === 'ready' && (
          <Tree
            key={id} aria-label={`${id}, its files by directory`} className={s.tree} nodes={nodes} empty="No files." guides
            defaultExpandedIds={treeBranchIds(nodes)} onAction={open}
          />
        )}
      </div>
    </section>
  );
}
