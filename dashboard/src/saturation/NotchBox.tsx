import { MotifFrame, motifs } from '@weasel-js/ui';
import type { ReactNode } from 'react';
import s from './NotchBox.module.css';

/** The title cut into the top border at its start. */
const NOTCH = motifs.notch({ align: 'start' });

/** A titled box of the ledger's summary row, in weasel's notch motif: `title` cuts the top border, `actions` sit at its
 *  other end. The root is a group named by its title. */
export function NotchBox({ title, actions, className, children }: { title: ReactNode; actions?: ReactNode; className?: string | undefined; children: ReactNode }) {
  return <MotifFrame motif={NOTCH} title={title} actions={actions} className={[s.box, className].filter(Boolean).join(' ')}>{children}</MotifFrame>;
}
