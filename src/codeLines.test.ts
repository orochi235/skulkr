import { describe, expect, it } from 'vitest';
import { codeLinesOf } from './codeLines.mjs';

describe('codeLinesOf', () => {
  it('leaves out blank lines and lines all comment, keeping code with a comment beside it', () => {
    expect(codeLinesOf('a.ts', '// one\n\nconst a = 1; // two\n/* three\n\n * four */\nconst b = 2; /* five\n six */ const c = 3;\n   \n')).toBe(3);
  });

  it('takes no comment from a string, a template, or a regular expression', () => {
    const lines = ["const a = 'http://x';", 'const b = "/*";', 'const c = `', '// text', '${f({ a: `/*` })} /*', '`;', 'const d = /[`"\'/*]/;', 'const e = /\\/*x/;', 'const g = 1 / 2; // half', 'h();'];
    expect(codeLinesOf('a.ts', lines.join('\n'))).toBe(lines.length);
  });

  it('reads other languages by their own comments', () => {
    expect(codeLinesOf('a.go', 'x := `\n// raw\n`\n// gone\n')).toBe(3);
    expect(codeLinesOf('a.css', '/* gone */\na { b: url(//x) }\n')).toBe(1);
    expect(codeLinesOf('a.sh', '# gone\necho "#kept" $#\n')).toBe(1);
    expect(codeLinesOf('a.html', '<!-- gone\n -->\n<p>\n')).toBe(1);
    expect(codeLinesOf('a.json', '{\n\n}\n')).toBe(2);
  });
});
