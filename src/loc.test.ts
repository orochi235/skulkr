import { describe, expect, it } from 'vitest';
import { countCStyle, countFile, countHashStyle, countMarkdown, countPython, languageOf } from './loc.mjs';

describe('loc counters', () => {
  it('splits C-style source into blank, comment and code, a trailing comment counting as code', () => {
    const c = countCStyle(['// head', '', 'const url = "http://x"; // tail', '/* a', '   b */', 'const t = `', '// not a comment', '`;', ''].join('\n'));
    expect(c).toMatchObject({ total: 8, blank: 1, comment: 3, trail: 1, code: 4 });
  });

  it('reads # comments only at a line start or after whitespace', () => {
    expect(countHashStyle('# c\na#b: 1\nx: 2 # t\n')).toMatchObject({ total: 3, comment: 1, trail: 1, code: 2 });
  });

  it("counts a Python docstring as comment, and its subtotal as docstring", () => {
    const c = countPython(['def f():', '    """Doc', '    more."""', '    # c', '    return 1  # t', ''].join('\n'));
    expect(c).toMatchObject({ total: 5, blank: 0, comment: 3, docstring: 2, trail: 1, code: 2 });
  });

  it('counts Markdown HTML comments and blank lines', () => {
    expect(countMarkdown('# T\n\n<!-- a\nb -->\ntext\n')).toMatchObject({ total: 5, blank: 1, comment: 2, code: 2 });
  });

  it('routes a file by its extension', () => {
    expect(languageOf('src/x.tsx')).toBe('typescript/js');
    expect(languageOf('a.yml')).toBe('yaml/config');
    expect(countFile('a.json', '{\n\n}\n')).toMatchObject({ total: 3, blank: 1, code: 2 });
  });
});
