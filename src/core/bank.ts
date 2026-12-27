import { findRepeats } from "./overlap";
import type { Row, Statement } from "./types";

/** A stretch no statement covers. Money moved in it when the balances on both sides differ. When they are the same, a whole month without a statement still counts. */
export interface Gap { from: string; to: string; difference: number }

/** Every statement of one account, joined into one list. */
export interface Bank {
  rows: Row[];
  opening: number | null;
  closing: number | null;
  gaps: Gap[];
  /** The days the statements say they cover, when that is more than their first and last line. */
  starts?: string;
  ends?: string;
  /** A statement does not add up by itself, so a line of it was probably misread. */
  misread?: boolean;
  files: string[];
  /** The files by themselves, to see whether one of them is really the export of the books. */
  parts?: Pick<Statement, "file" | "rows">[];
  /** Why the bank side cannot be trusted yet, in words. Empty when the printed balances prove every line. */
  doubts: string[];
}

const last = (s: Statement) => s.rows.at(-1)!.date;
const DAY = 86400000, apart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / DAY;
/** The printed days, when they fit the lines or are about a month. A longer range on the page, such as a tax year, is not what the statement covers. */
const periodOf = (s: Statement | undefined) => (s?.period && s.period[0] <= s.rows[0]!.date && s.period[1] >= last(s) && (apart(...s.period) <= 35 || (apart(s.period[0], s.rows[0]!.date) <= 7 && apart(s.period[1], last(s)) <= 7)) ? s.period : null);

/** The first and last day of the whole months between two days, or null when there is none. */
function monthsBetween(a: string, b: string): [string, string] | null {
  const step = (d: string, n: number) => { const [y, m] = d.split("-").map(Number); return new Date(Date.UTC(y!, m! - 1 + n, 1)); };
  const from = step(a, 1), to = new Date(+step(b, 0) - DAY), text = (d: Date) => d.toISOString().slice(0, 10);
  return from < to ? [text(from), text(to)] : null;
}

/** Books write money in under Debit, so their own balance only follows when every amount is turned round. */
function isBooks(s: Statement): boolean {
  const steps = s.rows.slice(1).map((r, i) => [r, s.rows[i]!] as const).filter(([r, p]) => r.balance !== null && p.balance !== null);
  return steps.length > 1 && [steps.filter(([r, p]) => r.balance! - p.balance! === -r.amount), steps.filter(([r, p]) => p.balance! - r.balance! === -p.amount)].some((ok) => ok.length >= steps.length * 0.9);
}

export function joinStatements(statements: Statement[]): Bank {
  const order = statements.filter((s) => s.rows.length).sort((a, b) => a.rows[0]!.date.localeCompare(b.rows[0]!.date) || last(a).localeCompare(last(b)));
  const { found, maybe } = findRepeats(order), skip = new Set(found.map((f) => `${f.statement}:${f.row}`));
  const doubts = order.flatMap((s) => [
    ...(s.check.status === "mismatch" ? [isBooks(s) ? `${s.file} looks like the export of your books. Remove it here and add it in the other box.` : `${s.file} does not add up by itself, so a line was probably misread. Try the CSV from the bank.`] : []),
    ...(s.check.status === "unchecked" ? [`${s.file} does not print enough balances to prove every line was read. The PDF, or a CSV with a balance column, does.`] : []),
    ...(s.incomplete ? [`Some lines of ${s.file} could not be read.`] : []),
  ]);
  for (const m of maybe) doubts.push(`${order[m.statement]!.file} looks like a repeat of ${order[m.like]!.file}. Remove one of them.`);

  const gaps: Gap[] = [];
  let end: Statement | undefined;
  for (const [i, s] of order.entries()) {
    // A day both files hold is counted once, so the second file really begins after the lines that were left out.
    const starts = s.opening === null ? null : s.opening + s.rows.reduce((n, r, j) => n + (skip.has(`${i}:${j}`) ? r.amount : 0), 0);
    if (end && s.rows[0]!.date >= last(end) && end.closing !== null && starts !== null && end.closing !== starts)
      gaps.push({ from: last(end), to: s.rows[0]!.date, difference: starts - end.closing });
    else if (end) {
      const none = monthsBetween(end.period && end.period[1] > last(end) ? end.period[1] : last(end), s.period && s.period[0] < s.rows[0]!.date ? s.period[0] : s.rows[0]!.date);
      if (none && s.rows[0]!.date > last(end)) gaps.push({ from: none[0], to: none[1], difference: 0 });
    }
    if (!end || last(s) >= last(end)) end = s;
  }
  const rows = order.flatMap((s, si) => s.rows.filter((_, ri) => !skip.has(`${si}:${ri}`)));
  const begins = periodOf(order[0]), finishes = periodOf(end);
  return { rows: rows.map((r, i) => [r, i] as const).sort(([a, i], [b, j]) => a.date.localeCompare(b.date) || i - j).map(([r]) => r), opening: order[0]?.opening ?? null, closing: end?.closing ?? null, gaps, doubts, ...(begins ? { starts: begins[0] } : {}), ...(finishes ? { ends: finishes[1] } : {}), ...(order.some((s) => s.check.status === "mismatch") ? { misread: true } : {}), files: order.map((s) => s.file), parts: order.map(({ file, rows }) => ({ file, rows })) };
}
