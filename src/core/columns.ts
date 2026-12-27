/** What a person can say about a table whose headings are not known. */
export interface Choice {
  /** The line with the headings, or -1 when the entries start at the first line. */
  head: number;
  date: number;
  words: number;
  /** One column with a sign, or two columns. */
  amount: number;
  into: number;
  out: number;
  balance: number;
  /** Money in is printed as minus. */
  flip: boolean;
  /** 11/30/2026 is the 30th of November. */
  monthFirst: boolean;
}

/** Thrown when a file holds a table but its headings say nothing. The person can then say which column is which. */
export class NeedsColumns extends Error {
  readonly table: string[][];
  constructor(message: string, table: string[][]) { super(message); this.name = "NeedsColumns"; this.table = table; }
}

const DATE = /^(?:[a-z]{3,9},?\s+)?(?:\d{1,2}(?:st|nd|rd|th)?[\s/.-]+(?:\d{1,2}|[a-z]{3,9})[\s/.,-]+'?\d{2,4}|\d{4}-\d{1,2}-\d{1,2})/i;
const MONEY = /^\(?[-+−]?\s*£?\s*[-+−]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?\)?\s*(?:cr|dr|-)?$/i;

export const widthOf = (table: string[][]) => Math.max(0, ...table.slice(0, 60).map((r) => r.length));

/** A first answer for the person to correct: the column with the dates, the one with the longest texts, and the figures. */
export function guess(table: string[][]): Choice {
  const some = table.slice(0, 60), width = widthOf(table), columns = Array.from({ length: width }, (_, i) => i);
  const share = (i: number, re: RegExp) => some.filter((r) => re.test(r[i] ?? "")).length;
  const best = (score: (i: number) => number, from = columns) => from.reduce((a, i) => (score(i) > (a < 0 ? 0 : score(a)) ? i : a), -1);
  const date = best((i) => share(i, DATE)), first = some.findIndex((r) => DATE.test(r[date] ?? ""));
  const money = columns.filter((i) => i !== date && share(i, MONEY) > 0 && some.slice(Math.max(0, first)).some((r) => /[.£]|^\s*[-−(]/.test(r[i] ?? "") && MONEY.test(r[i] ?? "")));
  const words = best((i) => some.reduce((n, r) => n + (MONEY.test(r[i] ?? "") ? 0 : (r[i] ?? "").length), 0), columns.filter((i) => i !== date && !money.includes(i)));
  // Two columns that are never filled in on the same line are money in and money out.
  const pair = money.length > 1 && some.slice(first).every((r) => !(r[money[0]!] && r[money[1]!] && !/^0*(\.0+)?$/.test(r[money[0]!]!) && !/^0*(\.0+)?$/.test(r[money[1]!]!)));
  return { head: first - 1, date, words, amount: pair ? -1 : (money[0] ?? -1), into: pair ? money[1]! : -1, out: pair ? money[0]! : -1, balance: (pair ? money[2] : money[1]) ?? -1, flip: false, monthFirst: some.some((r) => /^\d{1,2}[/.-](1[3-9]|2\d|3[01])[/.-]\d{2,4}/.test(r[date] ?? "")) };
}

/** Why a choice cannot work yet, or null. */
export function wrongWith(c: Choice): string | null {
  if (c.date < 0) return "Say which column has the date.";
  if (c.amount < 0 && (c.into < 0 || c.out < 0)) return "Say which column has the amount, or which two have money in and money out.";
  const used = [c.date, c.words, c.amount, c.into, c.out, c.balance].filter((i) => i >= 0);
  return new Set(used).size < used.length ? "One column is chosen twice." : null;
}

/** The same table with headings the readers know. */
export function arrange(table: string[][], c: Choice): string[][] {
  const other = (t: string) => { const m = t.trim(); return !m ? m : /^\(.*\)$/.test(m) ? m.slice(1, -1) : /^[-−]/.test(m) ? m.slice(1).trim() : `-${m.replace(/^\+/, "")}`; };
  const [into, out] = c.flip ? [c.out, c.into] : [c.into, c.out], two = c.amount < 0;
  const cell = (r: string[], i: number) => (i < 0 ? "" : (r[i] ?? ""));
  const day = (t: string) => (c.monthFirst ? t.replace(/^(\d{1,2})([/.-])(\d{1,2})(?=[/.-])/, "$3$2$1") : t);
  const body = table.slice(c.head + 1).map((r) => [
    day(cell(r, c.date)), cell(r, c.words) || (cell(r, c.date) ? "No description" : ""),
    ...(two ? [cell(r, into), cell(r, out)] : [c.flip ? other(cell(r, c.amount)) : cell(r, c.amount)]),
    ...(c.balance >= 0 ? [cell(r, c.balance)] : []),
  ]);
  return [["Date", "Description", ...(two ? ["Money in", "Money out"] : ["Amount"]), ...(c.balance >= 0 ? ["Balance"] : [])], ...body];
}

export const toCsv = (table: string[][]) => table.map((r) => r.map((c) => (/[",\n\r]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\r\n");
