import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { ResizeHandle } from '@weasel-js/ui/components/ResizeHandle';
import { readSize, useViewerPref } from '@dash/audits/viewerPref';
import { useAreaFilesUrl } from './areaFilesContext';
import { AreaFilesPanel } from './AreaFilesPanel';
import s from './AreaFilesPanel.module.css';

const FILES = { min: 160, max: 900, initial: 320 } as const;

/** `children` beside area `id`'s file list, split by a seam whose width the viewer keeps; `children` alone where the
 *  page cannot read files. */
export function FilesSplit({ id, children }: { id: string; children: ReactNode }) {
  const urlOf = useAreaFilesUrl();
  const [width, setWidth, keep] = useViewerPref('saturation.files', FILES.initial, readSize);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { ref.current?.style.setProperty('--files-width', `${width}px`); }, [width, urlOf]);
  if (!urlOf) return <>{children}</>;
  return (
    <div ref={ref} className={s.split}>
      {children}
      <ResizeHandle value={width} min={FILES.min} max={FILES.max} invert onInput={setWidth} onChange={keep} aria-label="Resize the file list" />
      <AreaFilesPanel id={id} />
    </div>
  );
}
