/**
 * Online mode privacy: before a prompt leaves the computer, email addresses, phone numbers
 * and profile links are replaced with placeholders ([EMAIL_1], [PHONE_1], [LINK_1]). The
 * placeholders are put back into the model's answer locally, so features keep working while
 * Google never receives the contact details. (A PDF re-read sends the file itself — the user
 * agreed to that in the Online-mode consent.)
 */
export interface Redaction {
  text: string;
  restore<T>(value: T): T;
  count: number;
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const LINK = /\b(?:https?:\/\/)?(?:www\.)?(?:linkedin\.com\/in|github\.com|gitlab\.com|twitter\.com|x\.com|behance\.net|dribbble\.com|kaggle\.com|leetcode\.com\/u?)\/[A-Za-z0-9_.\-/%]+/gi;
const PHONE = /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{1,4}\)[\s.-]?)?\d(?:[\s.-]?\d){5,15}/g;

function isPhone(candidate: string): boolean {
  const digits = candidate.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) return false;
  // a run of years ("2019 2020 2021") or a long plain number with separators that are all years is not a phone
  const groups = candidate.split(/[\s.\-()+]+/).filter(Boolean);
  if (groups.length > 1 && groups.every((g) => /^(19|20)\d{2}$/.test(g))) return false;
  return true;
}

export function redactContactDetails(input: string): Redaction {
  const map = new Map<string, string>();
  const counters = { EMAIL: 0, PHONE: 0, LINK: 0 };
  const byValue = new Map<string, string>();
  const placeholder = (kind: keyof typeof counters, value: string) => {
    const existing = byValue.get(`${kind}:${value}`);
    if (existing) return existing;
    const p = `[${kind}_${++counters[kind]}]`;
    map.set(p, value);
    byValue.set(`${kind}:${value}`, p);
    return p;
  };
  let text = input.replace(EMAIL, (m) => placeholder('EMAIL', m));
  text = text.replace(LINK, (m) => placeholder('LINK', m));
  text = text.replace(PHONE, (m) => (isPhone(m) ? placeholder('PHONE', m) : m));

  const restoreString = (s: string) => (map.size ? s.replace(/\[(EMAIL|PHONE|LINK)_\d+\]/g, (p) => map.get(p) ?? p) : s);
  const restore = <T>(value: T): T => {
    if (typeof value === 'string') return restoreString(value) as T;
    if (Array.isArray(value)) return value.map((v) => restore(v)) as T;
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, restore(v)])) as T;
    return value;
  };
  return { text, restore, count: map.size };
}
