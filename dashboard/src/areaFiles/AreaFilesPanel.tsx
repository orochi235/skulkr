import { useMemo } from 'react';
import { DataGrid, type DataGridColumn } from '@weasel-js/ui/components/DataGrid';
import { useAreaFilesUrl } from './areaFilesContext';
import { commonDirOf, useAreaFiles } from './useAreaFiles';
import s from './AreaFilesPanel.module.css';

type FileRow = { id: string; name: string; lines: number | null };

const COLUMNS: readonly DataGridColumn<FileRow>[] = [
  { id: 'name', header: 'File', className: s.name },
  { id: 'lines', header: 'Lines', numeric: true, render: (f) => (f.lines === null ? '–' : f.lines.toLocaleString('en-US')) },
];

/** Area `id`'s files at `main` with the lines each holds, in a list that scrolls on its own; nothing where the page
 *  cannot read files, as a snapshot. */
export function AreaFilesPanel({ id }: { id: string }) {
  const urlOf = useAreaFilesUrl();
  const state = useAreaFiles(urlOf ? urlOf(id) : null);
  const files = state.status === 'ready' ? state.files : null;
  const dir = files ? commonDirOf(files) : '';
  const rows = useMemo(() => (state.status === 'ready'
    ? state.files.map((f): FileRow => ({ id: f, name: f.slice(dir.length), lines: state.lines[f] ?? null }))
    : []), [state, dir]);
  const total = rows.reduce((n, r) => n + (r.lines ?? 0), 0);
  if (!urlOf) return null;
  return (
    <section className={s.panel} aria-label={`${id}, its files`}>
      <header className={s.head}>
        <h3 className={s.title}>Files</h3>
        {files && <span className={s.count}>{files.length.toLocaleString('en-US')} · {total.toLocaleString('en-US')} lines</span>}
      </header>
      {dir && <p className={s.dir} title={dir}>{dir}</p>}
      <div className={s.scroll}>
        {state.status === 'loading' && <p className={s.note}>Reading its files…</p>}
        {state.status === 'failed' && <p className={s.note}>Couldn&apos;t read its files: {state.error}</p>}
        {state.status === 'ready' && <DataGrid rows={rows} columns={COLUMNS} defaultSort={{ columnId: 'name', direction: 'asc' }} empty="No files." />}
      </div>
    </section>
  );
}
