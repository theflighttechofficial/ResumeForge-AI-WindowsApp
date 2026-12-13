/**
 * Small pure text helpers used by every importer stage. None of them change the
 * user's words: they only split, join and compare.
 */

/** Characters used as list bullets. U+F0B7 and friends are Word's Symbol-font bullets. */
const GLYPHS = new Set(['•', '●', '▪', '◦', '‣', '∙', '·', '○', '■', '□', '◆', '◇', '►', '▸', '▶', '➢', '➤', '✓', '✔', '⁃', '❖', '♦', '⁃']);
/** Glyphs that only count as a bullet when followed by a space ("- text", "* text"). */
const SPACED_GLYPHS = new Set(['-', '–', '—', '*', '+', 'o']);
const PUA_BULLETS = new Set([0xf0b7, 0xf0a7, 0xf076, 0xf0d8, 0xf0fc, 0xf06e, 0xf0a8, 0xf0e0, 0xf075, 0xf06c, 0xf0b2, 0xf0a2, 0xf09f, 0xf0de]);

export function isBulletGlyph(ch: string): boolean {
  if (!ch) return false;
  const cp = ch.codePointAt(0)!;
  return GLYPHS.has(ch) || PUA_BULLETS.has(cp) || (cp >= 0xe000 && cp <= 0xf8ff);
}

/**
 * Splits a leading bullet glyph off a line. Returns null when the line does not start
 * with one. "- text" and "* text" count; "-5%" and "2024 - 2025" do not.
 */
export function stripBulletGlyph(text: string): { glyph: string; rest: string } | null {
  const m = /^\s*(\S)(\s*)([\s\S]*)$/u.exec(text);
  if (!m) return null;
  const [, ch, space, rest] = m;
  if (isBulletGlyph(ch)) return { glyph: ch, rest: rest.trim() };
  if (SPACED_GLYPHS.has(ch) && space.length > 0 && rest.trim() && !/^\d/.test(rest)) {
    // a lowercase "o" bullet only when the rest reads like a sentence start
    if (ch === 'o' && !/^[A-Z]/.test(rest)) return null;
    return { glyph: ch, rest: rest.trim() };
  }
  return null;
}

/** Maps private-use bullet glyphs to "•" and expands ligatures some PDFs leave unmapped. */
export function normalizeItemText(s: string): string {
  const isControl = (cp: number) => (cp < 0x20 && cp !== 0x09 && cp !== 0x0a) || (cp >= 0x7f && cp <= 0x9f);
  // a lone control or private-use glyph is a list bullet from a font without a Unicode map
  if (/^\s*[\u0001-\u0008\u000b-\u001f\u007f-\u009f\uE000-\uF8FF]\s*$/.test(s)) return '•';
  let out = '';
  let first = true;
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (PUA_BULLETS.has(cp)) out += '•';
    else if (isControl(cp)) out += first ? '•' : '';
    else out += ch;
    if (ch.trim()) first = false;
  }
  return out
    .replace(/ﬁ/g, 'fi')
    .replace(/ﬂ/g, 'fl')
    .replace(/ﬀ/g, 'ff')
    .replace(/ﬃ/g, 'ffi')
    .replace(/ﬄ/g, 'ffl')
    .replace(/­/g, '')
    .replace(/ /g, ' ');
}

/** Heading key for matching: no whitespace, uppercase, no punctuation ("EXP ERIENC E" -> "EXPERIENCE"). */
export function normalizeHeading(s: string): string {
  return s
    .normalize('NFKC')
    .replace(/&/g, 'AND')
    .replace(/\s+/g, '')
    .toUpperCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/** "E X P E R I E N C E" -> "EXPERIENCE": only when every token is one letter. */
export function collapseSpacedLetters(s: string): string {
  const t = s.trim();
  return /^(?:\p{L}\s+){2,}\p{L}$/u.test(t) ? t.replace(/\s+/g, '') : t;
}

/** Collapses runs of whitespace; the importer compares and stores text this way. */
export const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * Joins a wrapped line to the text before it. A line ending in "-" followed by a
 * lowercase start is joined without a space and the hyphen is kept ("go-" + "arounds"
 * -> "go-arounds"). Hyphens are never deleted. Everything else joins with one space.
 */
export function joinWrapped(before: string, next: string): string {
  const a = before.replace(/\s+$/, '');
  const b = next.replace(/^\s+/, '');
  if (!a) return b;
  if (!b) return a;
  if (/[\p{L}\p{N}]-$/u.test(a) && /^[\p{Ll}\p{N}]/u.test(b)) return a + b;
  return `${a} ${b}`;
}

/**
 * Splits on any of the separators, but never inside (), [] or {}.
 * "RAG (FAISS, BM25), Git" -> ["RAG (FAISS, BM25)", "Git"].
 */
export function splitTopLevel(s: string, separators: string[] = [',']): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  const seps = [...separators].sort((a, b) => b.length - a.length);
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth = Math.max(0, depth - 1);
    if (depth === 0) {
      const sep = seps.find((x) => s.startsWith(x, i));
      if (sep) {
        out.push(cur);
        cur = '';
        i += sep.length - 1;
        continue;
      }
    }
    cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

/** Word tokens used by the fidelity guard: letters and digits, lowercased. */
export function tokens(s: string): string[] {
  return s.normalize('NFKC').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

export const EMAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
export const PHONE_RE = /(?:\+?\d[\d\s().-]{6,}\d)/;
export const URL_RE = /^(?:https?:\/\/)?(?:www\.)?(?:[\w-]+\.)+[a-z]{2,}(?:[/?#][^\s|]*)?$/i;
export const URL_IN_TEXT_RE = /(?:https?:\/\/)?(?:www\.)?(?:[\w-]+\.)+(?:com|org|net|io|dev|app|ai|me|co|in|edu|gov|xyz|tech|site|page|info|us|uk|de|vercel\.app|github\.io|netlify\.app)(?:\/[^\s|,]*)?/i;

export const isEmail = (s: string) => new RegExp(`^${EMAIL_RE.source}$`).test(s.trim());
export const isPhone = (s: string) => {
  const t = s.trim();
  return /^(?:(?:phone|mobile|tel|ph|cell)\s*[:.]?\s*)?\+?[\d\s().-]+$/i.test(t) && t.replace(/\D/g, '').length >= 8 && t.replace(/\D/g, '').length <= 15;
};
export const isUrl = (s: string) => URL_RE.test(s.trim()) && !isEmail(s) && /[a-z]/i.test(s) && !/^\d+(\.\d+)+$/.test(s.trim());
