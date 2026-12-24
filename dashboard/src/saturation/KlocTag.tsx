import { klocText } from './format';
import { KlocTint } from './KlocTint';
import s from './KlocTag.module.css';

/** An area's size as a tag beside its saturation's: its thousands of lines in their size's tier color (`KlocTint`), a
 *  dash where there is no count. */
export function KlocTag({ lines }: { lines: number | null }) {
  return (
    <span className={s.tag} title="Size: this area's lines of code, in thousands">
      <KlocTint lines={lines}>{klocText(lines)}</KlocTint> kloc
    </span>
  );
}
