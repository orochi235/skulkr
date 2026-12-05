import { describe, expect, it } from 'vitest';
import { rerunStep, unnameablePackagesIn } from './steps.mjs';

const log = [
  'postbuild|     [unnameable] 10/68 @weasel-js/diagram 1',
  'postbuild|     [unnameable] public declarations name 1 type(s) their package does not export:',
  'postbuild|     ',
  'postbuild|       @weasel-js/diagram: FitNode',
  'fleet-fail: postbuild npm run check:unnameable',
].join('\n');

describe('rerunStep', () => {
  it('reads the failing packages from the gate log, not the progress lines', () => {
    expect(unnameablePackagesIn(log)).toEqual(['diagram']);
  });

  it('runs check:unnameable over those packages, built first', () => {
    expect(rerunStep('npm run check:unnameable', log)).toBe('npm run -s check:unnameable -- --build $(ls -d packages/diagram apps/diagram 2>/dev/null)');
  });

  it('gives none for another step, or when no package is named', () => {
    expect(rerunStep('npm run build', log)).toBeNull();
    expect(rerunStep('npm run check:unnameable', 'fleet-fail: postbuild npm run check:unnameable')).toBeNull();
  });
});
