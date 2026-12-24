import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { KlocTag } from './KlocTag';

afterEach(cleanup);

describe('KlocTag', () => {
  it("shows an area's thousands of lines", () => {
    render(<KlocTag lines={3240} />);
    expect(screen.getByTitle(/Size/).textContent).toBe('3.2 kloc');
    expect(screen.getByTitle(/Size/).hasAttribute('data-tinted')).toBe(true);
  });

  it('shows a dash where there is no count', () => {
    render(<KlocTag lines={null} />);
    expect(screen.getByTitle(/Size/).textContent).toBe('– kloc');
  });
});
