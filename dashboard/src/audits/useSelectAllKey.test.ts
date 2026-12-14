import { fireEvent, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useSelectAllKey } from './useSelectAllKey';

describe('useSelectAllKey', () => {
  it('takes Mod+A on the page, but not in a field or a list that selects its own rows', () => {
    const all = vi.fn();
    renderHook(() => useSelectAllKey(all));
    expect(fireEvent.keyDown(document.body, { key: 'a', metaKey: true })).toBe(false);
    fireEvent.keyDown(document.body, { key: 'a', ctrlKey: true });
    fireEvent.keyDown(document.body, { key: 'a' });
    const input = document.body.appendChild(document.createElement('input'));
    fireEvent.keyDown(input, { key: 'a', metaKey: true });
    const list = document.body.appendChild(document.createElement('div'));
    list.setAttribute('role', 'grid');
    fireEvent.keyDown(list, { key: 'a', metaKey: true });
    expect(all).toHaveBeenCalledTimes(2);
  });
});
