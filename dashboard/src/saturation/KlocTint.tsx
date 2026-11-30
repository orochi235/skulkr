import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { klocColorOf } from './klocQuality';
import s from './KlocTint.module.css';

/** `children`, a figure for an area of `lines` lines, in that size's tier color (`klocColorOf`); in the text's own color
 *  under 1k or with no count. */
export function KlocTint({ lines, className, children }: { lines: number | null | undefined; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const color = klocColorOf(lines ?? null);
  useLayoutEffect(() => {
    if (color) ref.current?.style.setProperty('--kloc-color', color);
    else ref.current?.style.removeProperty('--kloc-color');
  }, [color]);
  return <span ref={ref} className={className ? `${s.tint} ${className}` : s.tint} data-tier={color ? '' : undefined}>{children}</span>;
}
