import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { tryParseColor, watchThemeOf } from '@weasel-js/core';
import { deepEqual } from '@weasel-js/registry';
import s from './does.module.css';

/** What a live scour run does that has a color of its own, as its pill names it (`pillOf`); any other wears `held`'s. */
export const DOES = ['delve', 'fix', 'spot', 'guided', 'land', 'split', 'triage', 'held'] as const;
export type Does = typeof DOES[number];

const isDoes = (pill: string): pill is Does => (DOES as readonly string[]).includes(pill);

/** The one of `DOES` a pill is colored as. */
export const doesOf = (pill: string): Does => (isDoes(pill) ? pill : 'held');

/** The class that sets `--does` to a pill's color. */
export const doesClass = (pill: string): string => s[doesOf(pill)]!;

/** Where the theme gives nothing the canvas can parse (jsdom resolves no `var()`): one gray. */
const FALLBACK = Object.fromEntries(DOES.map((d) => [d, '#777'])) as Record<Does, string>;

/** A pill naming what a run does (`text`, by default `does`), in `does`'s color; `className` sets its size. */
export function DoesPill({ does, text = does, className = '', title }: { does: string; text?: string; className?: string; title?: string }) {
  return <span className={`${s.pill} ${doesClass(does)} ${className}`} title={title}>{text}</span>;
}

/** Each pill's color as the canvas paints it, read from `does.module.css` and again whenever the theme or color mode
 *  may have changed. Render `probes` anywhere on the page. */
export function useDoesColors(): { probes: ReactNode; colors: Readonly<Record<Does, string>> } {
  const ref = useRef<HTMLSpanElement>(null);
  const [colors, setColors] = useState<Readonly<Record<Does, string>>>(FALLBACK);
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host) return;
    const refresh = () => setColors((was) => {
      const next = Object.fromEntries(DOES.map((d) => {
        const color = getComputedStyle(host.querySelector(`[data-does="${d}"]`)!).color;
        return [d, color && tryParseColor(color) ? color : FALLBACK[d]];
      })) as Record<Does, string>;
      return deepEqual(was, next) ? was : next;
    });
    refresh();
    return watchThemeOf(() => host, refresh);
  }, []);
  const probes = (
    <span ref={ref} className={s.probes} aria-hidden="true">
      {DOES.map((d) => <span key={d} data-does={d} className={`${doesClass(d)} ${s.probe}`} />)}
    </span>
  );
  return { probes, colors };
}
