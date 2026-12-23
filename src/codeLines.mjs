// Lines of code: those holding something besides blanks and comments.
import { extname } from 'node:path';

const SLASHES = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.go', '.swift', '.c', '.h', '.cc', '.cpp', '.hpp', '.m', '.mm', '.rs', '.java', '.kt', '.cs', '.scss', '.less', '.glsl', '.vert', '.frag', '.wgsl', '.metal', '.grit']);
const HASHES = new Set(['.py', '.rb', '.sh', '.bash', '.zsh', '.yml', '.yaml', '.toml']);
const SCRIPTS = /^\.[cm]?[jt]sx?$/;

// What each kind of file's code is cut into where it could hide a comment's opening or be one: strings and comments.
const LINE_STRINGS = String.raw`"(?:[^"\\\n]|\\[^])*"?|'(?:[^'\\\n]|\\[^])*'?`;
const TOKENS = {
  script: new RegExp(String.raw`\/\/[^\n]*|\/\*[^]*?(?:\*\/|$)|${LINE_STRINGS}|[\`{}\/]`, 'g'),
  slashes: new RegExp(String.raw`\/\/[^\n]*|\/\*[^]*?(?:\*\/|$)|"""[^]*?(?:"""|$)|${LINE_STRINGS}|\`[^\`]*\`?`, 'g'),
  css: new RegExp(String.raw`\/\*[^]*?(?:\*\/|$)|${LINE_STRINGS}`, 'g'),
  hashes: new RegExp(String.raw`(?<![^\s])#[^\n]*|"""[^]*?(?:"""|$)|'''[^]*?(?:'''|$)|${LINE_STRINGS}`, 'g'),
  markup: /<!--[^]*?(?:-->|$)/g,
};
const kindOf = (path) => {
  const ext = extname(path).toLowerCase();
  if (SCRIPTS.test(ext)) return 'script';
  if (SLASHES.has(ext)) return 'slashes';
  if (ext === '.css') return 'css';
  if (HASHES.has(ext)) return 'hashes';
  return ['.html', '.svg', '.xml', '.vue', '.svelte', '.md'].includes(ext) ? 'markup' : null;
};

const COMMENT = { script: /^\/[/*]/, slashes: /^\/[/*]/, css: /^\/\*/, hashes: /^#/, markup: /^<!--/ };
const REGEX = /\/(?:[^\\/[\n]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\//y;
const TEMPLATE_TEXT = /(?:[^\\`$]|\\[^]|\$(?!\{))*(`|\$\{|$)/y;
/** Whether a `/` after `before` opens a regular expression rather than divides. */
const opensRegex = (before) => /(?:^|[(,=:[!&|?{};+\-*%~^<>]|\b(?:return|typeof|case|in|of|delete|void|throw|new|else|do|await|yield))\s*$/.test(before);

/** `text` with its comments blanked, their line breaks kept, read as the file at `path` is written. */
export const withoutComments = (path, text) => {
  const kind = kindOf(path);
  if (!kind) return text;
  const re = new RegExp(TOKENS[kind]);
  const out = [];
  let from = 0;
  // A script's open braces, each whether it is a template's `${`, whose `}` goes back to the template's text.
  const braces = [];
  const template = (at) => {
    TEMPLATE_TEXT.lastIndex = at;
    if (TEMPLATE_TEXT.exec(text)[1] === '${') braces.push(true);
    re.lastIndex = TEMPLATE_TEXT.lastIndex;
  };
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const [token] = m;
    if (COMMENT[kind].test(token)) {
      out.push(text.slice(from, m.index), token.replace(/[^\n]+/g, ' '));
      from = re.lastIndex;
    } else if (kind !== 'script') continue;
    else if (token === '`') template(re.lastIndex);
    else if (token === '{') braces.push(false);
    else if (token === '}') { if (braces.pop()) template(re.lastIndex); }
    else if (token === '/' && opensRegex(text.slice(Math.max(0, m.index - 40), m.index))) {
      REGEX.lastIndex = m.index;
      if (REGEX.test(text)) re.lastIndex = REGEX.lastIndex;
    }
  }
  out.push(text.slice(from));
  return out.join('');
};

/** How many of `text`'s lines, the file at `path`, hold code: neither blank nor all comment. A kind of file whose
 *  comments are not known counts every line that is not blank. */
export const codeLinesOf = (path, text) => (withoutComments(path, text).match(/^.*\S.*$/gm) ?? []).length;
