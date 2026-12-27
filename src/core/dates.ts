const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\\.?";
// A two-digit year is only a year when no month follows it: "03 JAN 04 JAN" is two dates.
const NAMED = new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?[\\s-]*${MONTH}(?:,?[\\s-]*'?(\\d{4}|\\d{2}(?!\\s*${MONTH.replace("(", "(?:")}))(?![\\d,:]|\\.\\d))?\\.*(?=[\\s,]|$)`, "i");
const MONTH_FIRST = new RegExp(`^${MONTH}\\s*(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\.*(?=[\\s,]|$)`, "i");
const SLASH = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\.*(?=[\sT,]|$)/;
const ISO = /^(\d{4})-(\d{2})-(\d{2})(?=[\sT]|$)/;
const WEEKDAY = /^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+(?=\d)/i;

export interface FoundDate {
  day: number;
  month: number;
  year: number | null;
  /** The year was printed as two digits, so it may be something else. */
  short: boolean;
  /** Characters used at the start of the text. */
  length: number;
}

export function dateAtStart(text: string): FoundDate | null {
  const skip = WEEKDAY.exec(text)?.[0].length ?? 0;
  const rest = text.slice(skip);
  const month3 = (m: string) => MONTHS.indexOf(m.toLowerCase().slice(0, 3)) + 1;
  let day: number, month: number, year: number | null;
  let m = ISO.exec(rest);
  if (m) [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else if ((m = SLASH.exec(rest))) [day, month, year] = [Number(m[1]), Number(m[2]), full(m[3]!)];
  else if ((m = NAMED.exec(rest))) [day, month, year] = [Number(m[1]), month3(m[2]!), m[3] ? full(m[3]) : null];
  else if ((m = MONTH_FIRST.exec(rest))) [month, day, year] = [month3(m[1]!), Number(m[2]), m[3] ? full(m[3]) : null];
  else return null;
  // A year no statement can have is a typing mistake or some other number, so it counts as not printed.
  if (year !== null && (year < FIRST_YEAR || year > LAST_YEAR)) year = null;
  if (!isDay(year ?? 2000, month, day)) return null;
  return { day, month, year, short: year !== null && !m[0].includes(String(year)), length: skip + m[0].length };
}

const FIRST_YEAR = 1990, LAST_YEAR = 2099;
/** True for a day that exists: not 31 February, not month 98. */
const isDay = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};
/** True for text such as 2026-05-01 that names a day a statement can have. */
export function isDate(text: string): boolean {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(text);
  return !!m && Number(m[1]) >= FIRST_YEAR && Number(m[1]) <= LAST_YEAR && isDay(Number(m[1]), Number(m[2]), Number(m[3]));
}

const full = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));

export const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

const DATE_START = /(?<![\w/.-])(?:\d{1,4}(?=[\s/.-]|st|nd|rd|th|[a-z]{3})|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d)/gi;

/**
 * The dates a statement covers. A printed range such as "1 May to 31 May 2026" is
 * trusted over everything else; otherwise it is every date that carries a full year.
 * Each line is read by itself, so a day on one line never pairs with a number on the next.
 */
export interface StatementDates {
  dates: string[];
  isPeriod: boolean;
  /** Dates years apart and nothing to say which one is the statement's own. */
  unsure: boolean;
}

export function statementDates(lines: string[]): StatementDates {
  const loose: string[] = [], short: string[] = [], own: string[] = [];
  for (const line of lines) {
    for (const m of line.matchAll(DATE_START)) {
      const text = line.slice(m.index);
      const a = dateAtStart(text);
      if (!a) continue;
      const join = /^\s*(?:to|until|through|and|[-–—])\s*/i.exec(text.slice(a.length));
      const b = join ? dateAtStart(text.slice(a.length + join[0].length)) : null;
      if (b?.year) {
        const to = iso(b.year, b.month, b.day);
        let from = iso(a.year ?? b.year, a.month, a.day);
        if (!a.year && from > to) from = iso(b.year - 1, a.month, a.day);
        if (from <= to) return { dates: [from, to], isPeriod: true, unsure: false };
      }
      if (a.year && a.year > 2000 && a.year < 2100) {
        (a.short ? short : loose).push(iso(a.year, a.month, a.day));
        if (/^.{0,20}\b(statement|period|issued?)\b.{0,25}$/i.test(line.slice(0, m.index))) own.push(iso(a.year, a.month, a.day));
      }
    }
  }
  if (own.length) return { dates: [own.sort().at(-1)!], isPeriod: false, unsure: false };
  // A date in the small print can be years old, so days without a year are placed near the latest date, not the first.
  const all = (loose.length ? loose : short).sort();
  const unsure = all.length > 1 && Date.parse(all.at(-1)!) - Date.parse(all[0]!) > 400 * 86400000;
  return { dates: all.slice(-1), isPeriod: false, unsure };
}

/** Picks the year that puts a day and month closest to the statement's own dates. */
export function resolveYear(d: FoundDate, known: string[]): string | null {
  if (d.year && !(d.short && known.length && known.every((k) => Math.abs(Number(k.slice(0, 4)) - d.year!) > 2))) return iso(d.year, d.month, d.day);
  if (!known.length) return null;
  const first = Date.parse(known[0]!), last = Date.parse(known.at(-1)!);
  const years = new Set(known.flatMap((k) => [Number(k.slice(0, 4)) - 1, Number(k.slice(0, 4))]));
  let best: string | null = null, score = Infinity;
  for (const y of years) {
    const text = iso(y, d.month, d.day);
    if (!isDate(text)) continue; // 29 February, in a year without one
    const t = Date.parse(text);
    const off = t < first ? first - t : t > last ? t - last : 0;
    if (off < score) [best, score] = [text, off];
  }
  return best;
}
