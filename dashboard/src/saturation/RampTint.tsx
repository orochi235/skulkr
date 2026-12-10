import { useLayoutEffect, useRef, type ReactNode } from 'react';
import s from './RampTint.module.css';

/** `children` in `color`'s hue, a color off one of the map's ramps (`rampAt`), lightened or darkened to read as text;
 *  in the text's own color where `color` is null. */
export function RampTint({ color, children }: { color: string | null; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (color) ref.current?.style.setProperty('--ramp-color', color);
    else ref.current?.style.removeProperty('--ramp-color');
  }, [color]);
  return <span ref={ref} className={s.tint} data-tinted={color ? '' : undefined}>{children}</span>;
}
