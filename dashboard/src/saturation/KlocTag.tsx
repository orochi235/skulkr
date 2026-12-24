import { klocText } from './format';
import { klocColorOf } from './klocQuality';
import s from './KlocTag.module.css';

/** An area's size as a tag beside its saturation's, filled as that one is: its thousands of lines on their size's tier
 *  color (`klocColorOf`), on a neutral under 1k, and a dash where there is no count. */
export function KlocTag({ lines }: { lines: number | null }) {
  const color = klocColorOf(lines);
  return (
    <span
      className={s.tag}
      ref={(el) => { if (color) el?.style.setProperty('--ramp-color', color); else el?.style.removeProperty('--ramp-color'); }}
      data-tinted={color ? '' : undefined}
      data-empty={lines === null ? '' : undefined}
      title="Size: this area's lines of code, in thousands"
    >
      {klocText(lines)} kloc
    </span>
  );
}
