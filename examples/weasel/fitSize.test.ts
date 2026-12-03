import { describe, expect, it } from 'vitest';
import { oversOf, raisedAllowOf } from './fitSize.mjs';

const report = `check:size — over 400 lines or a function over 120, past what the allowlist records:
  packages/d3/src/transition.ts    326 lines, longest function  125
  packages/a/src/big.ts    455 lines, longest function   80

Split the file along what owns what. --update never raises an entry.`;

describe("weasel's size fit", () => {
  it("reads each file check:size reports over its cap", () => {
    expect(oversOf(report)).toEqual([
      { path: 'packages/d3/src/transition.ts', lines: 326, longestFunction: 125 },
      { path: 'packages/a/src/big.ts', lines: 455, longestFunction: 80 },
    ]);
  });

  it('records each at what it measured, only past its cap, keeping the rest sorted', () => {
    const allow = { 'packages/z/src/old.ts': { longestFunction: 130 }, 'packages/d3/src/transition.ts': { longestFunction: 121 } };
    expect(raisedAllowOf(allow, oversOf(report))).toEqual({
      'packages/a/src/big.ts': { lines: 455 },
      'packages/d3/src/transition.ts': { longestFunction: 125 },
      'packages/z/src/old.ts': { longestFunction: 130 },
    });
    expect(Object.keys(raisedAllowOf(allow, oversOf(report)))).toEqual(['packages/a/src/big.ts', 'packages/d3/src/transition.ts', 'packages/z/src/old.ts']);
  });
});
