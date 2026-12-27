/** Words that say how money moved, or what kind of company it was, and not who it was. */
const COMMON = new Set("the and for from with ltd limited plc llp inc uk gb co card payment payments paid debit credit direct transfer faster online banking bill standing order ref reference invoice inv vis dd so bgc fpi fpo pos chq cheque number bank account purchase receipt sales sale expense spend receive money wage wages salary salaries payroll via visa mastercard contactless com www jan feb mar apr may jun jul aug sep oct nov dec twice description".split(" "));

/** Names too short to count as a word by themselves. */
const SHORT: [RegExp, string][] = [[/\bm\s?&\s?s\b|\bmarks (and|&) spencer\b/g, " marksspencer "], [/\bb\s?&\s?q\b/g, " bandq "], [/\bo2\b/g, " otwo "], [/\bbp\b/g, " bpfuel "], [/\bee\b/g, " eemobile "], [/\bbt\b/g, " btgroup "]];
const wordsOf = (text: string) => [...new Set(SHORT.reduce((t, [re, name]) => t.replace(re, name), text.toLowerCase()).normalize("NFKD").replace(/[\u0300-\u036f']/g, "").split(/[^a-z]+/).filter((w) => w.length > 2 && !COMMON.has(w)))];
/** "tesco" and "tescostores", "sainsbury" and "sainsburys". */
const near = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));

const seen = new Map<string, string[]>();
const words = (text: string) => { let w = seen.get(text); if (!w) { if (seen.size > 50000) seen.clear(); seen.set(text, (w = wordsOf(text))); } return w; };

/** How much two descriptions name the same payee, from 0 to 1. */
export function likeness(a: string, b: string): number {
  const x = words(a), y = words(b);
  if (!x.length || !y.length) return 0;
  const [few, many] = x.length <= y.length ? [x, y] : [y, x];
  return few.filter((w) => many.some((v) => near(w, v))).length / few.length;
}
/** One of the two may say more, but nothing in them differs: "Shell" and "Shell Leeds", not "A Patel" and "R Patel". */
export const sameName = (a: string, b: string) => {
  const initials = (t: string): string[] => t.toLowerCase().match(/\b[a-z]\b/g) ?? [], x = initials(a), y = initials(b);
  return a === b || (likeness(a, b) === 1 && (!x.length || !y.length || x.some((i) => y.includes(i))));
};
export const samePayee = (a: string, b: string) => likeness(a, b) >= 0.5;

/** A cheque or invoice number that stands in both. */
export const sameNumber = (a: string, b: string) => {
  const of = (t: string) => new Set(t.match(/\d{3,}/g)?.filter((n) => !/^(19|20)\d\d$/.test(n)).map((n) => n.replace(/^0+/, "")) ?? []);
  const x = of(a);
  return [...of(b)].some((n) => x.has(n));
};
