import { isEditableTarget } from '@weasel-js/gestures';
import { useEffect } from 'react';

/** Mod+A anywhere on the page calls `selectAll`, in place of selecting the page's text, unless something under the key
 *  claims it first: a field being typed in, a list or grid that selects its own rows, a dialog or menu, or a handler
 *  that already prevented its default. */
export function useSelectAllKey(selectAll: () => void): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'a' || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
      if (e.defaultPrevented || isEditableTarget(e.target)) return;
      if (e.target instanceof Element && e.target.closest('[role="dialog"], [role="menu"], [role="listbox"], [role="grid"], [role="treegrid"]')) return;
      e.preventDefault();
      selectAll();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [selectAll]);
}
