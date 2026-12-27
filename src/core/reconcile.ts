import type { Bank } from "./bank";
import { iso } from "./dates";
import { turned, type Ledger } from "./ledger";
import { likeness, sameNumber, sameName, samePayee } from "./payee";
import type { Row } from "./types";
import { amount } from "./words";

/**
 * Finds out why the books and the bank differ.
 *
 * Everything rests on one sum: the balance in the books, plus the effect of every cause, is the balance at the bank.
 * Whatever is left over is shown as "not explained" and never hidden. Fixed rules, no guessing by a model: the same
 * files always give the same answer. The rules and their limits are in docs/matching.md.
 */

export type Kind =
  | "missing" // at the bank, not in the books
  | "twice" // in the books once too often
  | "transfer" // the same, for money moved between two accounts
  | "amount" // in both, with another amount
  | "sign" // in both, but in one it is money in and in the other money out
  | "late" // in the books, not at the bank yet
  | "books" // in the books, never at the bank
  | "account" // in the books of another account of this client
  | "date" // in both, but the books have it after the period
  | "opening" // the two already differed at the start
  | "gap" // a statement is missing
  | "unexplained";

export interface Cause {
  id: string;
  /** The line it is about, the one of the bank first. It stays the same when the kind changes. */
  line: string;
  kind: Kind;
  /** What to add to the balance in the books. */
  effect: number;
  bank: Row[];
  books: Row[];
  /** The same amount as another entry of those ten days, so it may be that payment entered again under another name. */
  maybe?: boolean;
  /** On the statement on days the export does not reach. */
  outside?: boolean;
  /** The person said it is real and still on its way. */
  said?: boolean;
  /** For "opening": the last month before the period that has a statement here, or that a statement was misread. */
  earlier?: string;
  misread?: boolean;
  /** For "missing": the day the books have the same payment, long after the period. */
  since?: string;
  /** For "gap": the balance is the same on both sides, so perhaps nothing happened in these days. */
  calm?: { from: string; to: string };
  /** For "account": the name of the other account. */
  other?: string;
  /** The line in the books that is one too many or not at the bank, for `Settings.waiting`. */
  key?: string;
}

/** Lines that belong together but are not one to one, or lie far apart. A person can say they do not. */
export interface Group { id: string; bank: Row[]; books: Row[]; /** A person put these together. */ hand?: boolean; /** False when more than one answer fitted, or only the amounts say so, and nobody has agreed yet. */ sure: boolean }

export interface Settings {
  from?: string;
  to?: string;
  /** The balance the software shows at the end of the last day, when the export does not say. */
  booksClosing?: number;
  bankClosing?: number;
  /** Groups and near matches the person took apart. */
  apart?: string[];
  /** Unsure matches the person agreed with. */
  agreed?: string[];
  /** Lines the person says have simply not reached the bank yet. */
  waiting?: string[];
  /** Names on the statement and in the books that the person says are one payee. See `nameKey`. */
  names?: string[];
  /** Pairs the person put together, as "key of the bank line + key of the entry". */
  joined?: string[];
  /** How many days the two dates of one payment may lie apart without a question. Five unless the person chooses. */
  near?: number;
}

export interface Result {
  from: string;
  to: string;
  bankOpening: number | null;
  bankClosing: number | null;
  booksOpening: number | null;
  booksClosing: number | null;
  /** Books minus bank. Null while one of the two balances is not known. */
  difference: number | null;
  causes: Cause[];
  groups: Group[];
  /** Entered before the period and at the bank inside it, so nothing is wrong with these. */
  carried: Row[];
  /** The other way round: at the bank before the period and entered inside it. */
  settled: Row[];
  /** Pairs of one amount within a few days whose names do not agree. */
  loose: Group[];
  /** Entries of the books that were taken back there again, so the bank never had either. */
  voided: { rows: [Row, Row]; keys: [string, string] }[];
  /** Months without a statement in which, the person said, nothing happened. */
  quiet: { id: string; from: string; to: string }[];
  /** The balance of the books was typed by the person. */
  typedBooks?: boolean;
  /** The export runs the other way round from the bank and was turned round. What the software itself shows is minus the balance here. */
  turned?: boolean;
  /** The pairs nothing is wrong with. */
  pairs: { id: string; bank: Row; books: Row }[];
  /** The end of the month, when the books go on after the last line of the statement. The person knows whether the statement does too. */
  monthEnd?: string;
  /** The last line of the statements, when it is after the chosen end. */
  goesOn?: string;
  /** The last day is the one the statement itself prints. */
  printed?: boolean;
  /** A statement does not add up by itself. */
  misread?: boolean;
  /** The first and last entry of an export that stops or starts too early or late for the statement: then nothing is missing, it was not exported. */
  short?: { first: string; last: string };
  /** Lines on the statement and in the books that belong together. */
  matched: number;
  /** The lines of the period on both sides, with money in as plus. */
  bank: Row[];
  books: Row[];
  proven: boolean;
  /** Every line is the same on both sides, down to the names. Books filled from a bank feed can look like this, and so does one file added twice. */
  twins?: boolean;
  /** Reasons a result of nought would still not prove anything. */
  doubts: string[];
}

/** Two names as one key, without the figures and dates that change every month. */
const bare = (t: string) => t.toLowerCase().replace(/[^a-z&]+/g, " ").trim();
export const nameKey = (bank: string, books: string) => `${bare(bank)} = ${bare(books)}`;

const DAY = 86400000;
export const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / DAY;
const sum = (rows: Row[]) => rows.reduce((n, r) => n + r.amount, 0);

const CLOSE = 5, FAR = 45, LATE = 10, OLD = 200, FEW = 3;

/** A line, with a key that stays the same when the file is read again. */
export interface Line { row: Row; key: string; side: "bank" | "books"; used: boolean }
function linesOf(rows: Row[], side: Line["side"]): Line[] {
  const count = new Map<string, number>();
  return rows.map((row) => {
    const text = `${row.date}|${row.amount}|${row.description}`, n = (count.get(text) ?? 0) + 1;
    count.set(text, n);
    return { row, key: `${side}|${text}|${n}`, side, used: false };
  });
}

export const endOfMonth = (date: string) => { const [y, m] = date.split("-").map(Number) as [number, number]; return iso(y, m, new Date(Date.UTC(y, m, 0)).getUTCDate()); };

/** Pairs as many lines of one amount as possible, both sides in date order, with the fewest days between them. */
function pairUp(a: Line[], b: Line[], allowed: (x: Line, y: Line) => boolean): [Line, Line][] {
  if (a.length === 1 && b.length === 1) return allowed(a[0]!, b[0]!) ? [[a[0]!, b[0]!]] : [];
  if (a.length * b.length > 40000) { // a year of daily tolls: walk down both lists, which is as good when they are this regular
    const out: [Line, Line][] = [];
    for (let i = 0, j = 0; i < a.length && j < b.length;) if (allowed(a[i]!, b[j]!)) out.push([a[i++]!, b[j++]!]); else if (a[i]!.row.date <= b[j]!.row.date) i++; else j++;
    return out;
  }
  type Score = { n: number; cost: number };
  const better = (x: Score, y: Score) => x.n > y.n || (x.n === y.n && x.cost < y.cost);
  const grid: { score: Score; take: 0 | 1 | 2 }[][] = Array.from({ length: a.length + 1 }, () => Array.from({ length: b.length + 1 }, () => ({ score: { n: 0, cost: 0 }, take: 1 as const })));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
    let best: { score: Score; take: 0 | 1 | 2 } = { score: grid[i + 1]![j]!.score, take: 1 };
    if (better(grid[i]![j + 1]!.score, best.score)) best = { score: grid[i]![j + 1]!.score, take: 2 };
    if (allowed(a[i]!, b[j]!)) {
      const s = grid[i + 1]![j + 1]!.score, with_ = { n: s.n + 1, cost: s.cost + days(a[i]!.row.date, b[j]!.row.date) };
      if (!better(best.score, with_)) best = { score: with_, take: 0 };
    }
    grid[i]![j] = best;
  }
  const out: [Line, Line][] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    const { take } = grid[i]![j]!;
    if (take === 0) out.push([a[i++]!, b[j++]!]); else if (take === 1) i++; else j++;
  }
  return out;
}

const free = (list: Line[]) => list.filter((l) => !l.used);
const byAmount = (list: Line[]) => {
  const map = new Map<number, Line[]>();
  for (const l of free(list)) { const have = map.get(l.row.amount); if (have) have.push(l); else map.set(l.row.amount, [l]); }
  return map;
};

/** Finds the unused lines within some days of a date without going through all of them. */
function near(list: Line[]) {
  const on = new Map<string, Line[]>();
  for (const l of list) { const have = on.get(l.row.date); if (have) have.push(l); else on.set(l.row.date, [l]); }
  return (date: string, n: number) => {
    const out: Line[] = [], start = Date.parse(date) - n * DAY;
    for (let i = 0; i <= 2 * n; i++) for (const l of on.get(new Date(start + i * DAY).toISOString().slice(0, 10)) ?? []) if (!l.used) out.push(l);
    return out;
  };
}

/** The slips people make when typing a figure: digits swapped, one digit wrong, missing or extra, or the point in the wrong place. */
export function isSlip(a: number, b: number, /** Both are for the same payee, so a short figure is enough. */ samePerson = false): boolean {
  const x = String(Math.abs(a)), y = String(Math.abs(b));
  if (Math.sign(a) !== Math.sign(b) || a === b) return false;
  if (Math.abs(a) === Math.abs(b) * 10 || Math.abs(b) === Math.abs(a) * 10 || Math.abs(a) === Math.abs(b) * 100 || Math.abs(b) === Math.abs(a) * 100) return true;
  if (x.length < 3 || y.length < 3) return false;
  if (x.length === y.length) {
    const off = [...x].flatMap((d, i) => (d === y[i] ? [] : [i]));
    return off.length === 1 || (off.length === 2 && off[1]! - off[0]! === 1 && x[off[0]!] === y[off[1]!] && x[off[1]!] === y[off[0]!]);
  }
  const [short, long] = x.length < y.length ? [x, y] : [y, x];
  return long.length === short.length + 1 && short.length >= (samePerson ? 3 : 4) && [...long].some((_, i) => long.slice(0, i) + long.slice(i + 1) === short);
}

/** Up to two different sets of lines that add up to a target. The nearest lines are tried first. */
function setsFor(target: Line, pool: Line[], within: number): Line[][] {
  const list = pool
    .filter((l) => Math.sign(l.row.amount) === Math.sign(target.row.amount) && Math.abs(l.row.amount) < Math.abs(target.row.amount) && days(l.row.date, target.row.date) <= within)
    .sort((a, b) => days(a.row.date, target.row.date) - days(b.row.date, target.row.date) || likeness(b.row.description, target.row.description) - likeness(a.row.description, target.row.description))
    .slice(0, 14);
  const found: Line[][] = [], names = new Set<string>();
  const oneOrigin = (set: Line[]) => set.every((l) => l.row.date === set[0]!.row.date) || set.every((l) => samePayee(l.row.description, target.row.description)) || set.every((l) => samePayee(l.row.description, set[0]!.row.description));
  const walk = (from: number, left: number, set: Line[]) => {
    if (found.length > 1) return;
    if (left === 0) {
      if (set.length < 2 || (set.length > 3 && !oneOrigin(set))) return;
      const name = set.map((l) => `${l.row.amount} ${l.row.description}`).sort().join("|");
      if (!names.has(name)) { names.add(name); found.push([...set]); }
      return;
    }
    if (set.length === 6) return;
    for (let i = from; i < list.length; i++) {
      const next = left - list[i]!.row.amount;
      if (next !== 0 && Math.sign(next) !== Math.sign(left)) continue;
      walk(i + 1, next, [...set, list[i]!]);
    }
  };
  walk(0, target.row.amount, []);
  return found;
}

/** Lines out of a list that add up to a total, fewest first. Null when none do, or, if only one answer will do, when several fit. */
function addingTo(total: number, list: Line[], onlyOne = false): Line[] | null {
  const pool = list.slice(0, 16), found: Line[][] = [];
  const walk = (size: number, from: number, left: number, set: Line[]) => {
    if (found.length > (onlyOne ? 1 : 0)) return;
    if (set.length === size) { if (left === 0) found.push(set); return; }
    for (let i = from; i < pool.length; i++) walk(size, i + 1, left - pool[i]!.row.amount, [...set, pool[i]!]);
  };
  for (let size = 1; size <= 4 && !(found.length && !onlyOne); size++) walk(size, 0, total, []);
  return found.length === 1 ? found[0]! : null;
}

/** How many payments of the statement have a line of the same amount within a few days. */
export const overlap = (bank: Row[], books: Row[]) => {
  const at = new Map<number, string[]>();
  for (const r of books) at.set(r.amount, [...(at.get(r.amount) ?? []), r.date]);
  return bank.filter((r) => at.get(r.amount)?.some((d) => days(d, r.date) <= CLOSE)).length;
};

export function reconcile(bank: Bank, given: Ledger, settings: Settings = {}): Result {
  const NEAR = settings.near ?? CLOSE;
  // The export may show money in as minus: always for some card accounts, or when a bank file's own columns were used.
  const back = turned(given), standsRight = !!given.opening && given.opening === bank.opening;
  const isTurned = !standsRight && overlap(bank.rows, back.rows) > overlap(bank.rows, given.rows), books = isTurned ? back : given;

  // The balance at the bank is only known up to the last day the statement covers, or its last line when it does not say, so that is where the check ends unless the person says more.
  const first = bank.rows[0]!.date, line = bank.rows.at(-1)!.date, last = bank.ends && bank.ends > line ? bank.ends : line;
  const to = settings.to && settings.to >= (settings.from ?? first) ? settings.to : last < (settings.from ?? first) ? settings.from! : last;
  const typedBank = settings.bankClosing ?? null;
  const upTo = (r: Row) => r.date <= to;
  // How far the statements run without a hole. After that nothing says whether an entry reached the bank.
  const known = bank.gaps.filter((g) => g.to > to).map((g) => g.from).sort()[0] ?? last;
  const bankClosing = typedBank ?? (bank.closing === null ? null : bank.closing - sum(bank.rows.filter((r) => !upTo(r))) - bank.gaps.filter((g) => g.to > to).reduce((n, g) => n + g.difference, 0));
  // Software that shows what is owed as a plus also shows the balance that way. A current account keeps the sign that was typed.
  const typed = settings.booksClosing ?? null, typedBooks = typed !== null && isTurned && bankClosing !== null && ((typed > 0 && bankClosing < 0) || -typed === bankClosing) ? -typed : typed;
  const booksClosing = typedBooks ?? (books.closing !== null ? books.closing - sum(books.rows.filter((r) => !upTo(r))) : books.opening !== null ? books.opening + sum(books.rows.filter(upTo)) : null);
  // With a balance at each end of the export, its lines have to add up to the difference between them.
  const own = typedBooks === null && books.opening !== null && books.closing !== null ? books.closing - books.opening - sum(books.rows) : 0;
  // A hole counts in the period it ends in, unless the period starts just where the statements go on again.
  const opening = (from: string) => {
    const inside = (r: Row) => r.date >= from && upTo(r), gaps = bank.gaps.filter((g) => g.to <= to && g.to >= from && !(g.from < from && days(g.to, from) <= 7));
    return {
      gaps, bankIn: bank.rows.filter(inside), booksIn: books.rows.filter(inside),
      bankOpening: bankClosing === null ? null : bankClosing - sum(bank.rows.filter(inside)) - gaps.reduce((n, g) => n + g.difference, 0),
      booksOpening: booksClosing === null ? null : booksClosing - sum(books.rows.filter(inside)) - own,
    };
  };
  // Back to the day the statement says it starts, or the first of the month, when nothing was entered in those days, or when both sides agree there.
  const month = bank.starts && bank.starts <= first ? bank.starts : `${first.slice(0, 8)}01`, wider = opening(month);
  const whole = days(first, month) <= 7 && month <= to && (wider.bankOpening === wider.booksOpening || !books.rows.some((r) => r.date >= month && r.date < first));
  const from = settings.from ?? (whole ? month : first <= to ? first : to);
  const { gaps, bankIn, booksIn, bankOpening, booksOpening } = opening(from);

  const before = books.rows.filter((r) => r.date < from);
  const b = linesOf(bankIn, "bank"), l = linesOf(booksIn, "books"), early = linesOf(before.filter((r) => days(r.date, from) <= OLD), "books"), next = linesOf(books.rows.filter((r) => r.date > to && days(r.date, to) <= LATE), "books");
  const apart = new Set(settings.apart ?? []), waiting = new Set(settings.waiting ?? []), agreed = new Set(settings.agreed ?? []);
  const causes: Cause[] = [], groups: Group[] = [], loose: Group[] = [], pairs: Result["pairs"] = [], doubts = [...bank.doubts];
  const idOf = (x: Line[], y: Line[]) => [...x, ...y].map((e) => e.key).join(" + ");
  const take = (...list: Line[]) => { for (const e of list) e.used = true; };
  const pair = (x: Line, y: Line) => { take(x, y); pairs.push({ id: idOf([x], [y]), bank: x.row, books: y.row }); };
  const add = (kind: Kind, effect: number, x: Line[], y: Line[]) => { take(...x, ...y); causes.push({ id: `${kind}: ${idOf(x, y)}`, line: (x[0] ?? y.at(-1))?.key ?? kind, kind, effect, bank: x.map((e) => e.row), books: y.map((e) => e.row), ...(!x.length && y.length ? { key: y.at(-1)!.key } : {}) }); };
  const canPair = (x: Line, y: Line) => !apart.size || !apart.has(idOf([x], [y]));
  const exact = (pool: Line[], ok: (x: Line, y: Line) => boolean, done: (x: Line, y: Line) => void) => {
    const theirs = byAmount(pool);
    for (const [amount, mine] of byAmount(b)) { const other = theirs.get(amount); if (other) for (const [x, y] of pairUp(mine, other, (p, q) => ok(p, q) && canPair(p, q))) done(x, y); }
  };
  const match = (into: Group[], x: Line[], y: Line[], sure: boolean) => { take(...x, ...y); const id = idOf(x, y); into.push({ id, bank: x.map((e) => e.row), books: y.map((e) => e.row), sure: sure || agreed.has(id) }); };
  const close = (x: Line, y: Line) => days(x.row.date, y.row.date) <= NEAR;
  const names = new Set(settings.names ?? []);
  const alike = (x: Line, y: Line) => samePayee(x.row.description, y.row.description) || sameNumber(x.row.description, y.row.description) || (names.size > 0 && names.has(nameKey(x.row.description, y.row.description)));

  // A cheque number names one payment. The reference of a direct debit is the same every month and says nothing about which.
  const bearing = new Map<string, boolean>();
  const numbered = (x: Line, y: Line) => {
    if (!sameNumber(x.row.description, y.row.description)) return false;
    const k = y.row.description, once = (list: Row[]) => list.filter((r) => sameNumber(r.description, k)).length < 2;
    if (!bearing.has(k)) bearing.set(k, once(bank.rows) && once(books.rows));
    return bearing.get(k)!;
  };

  // What the books had more, or less, than the bank when the period began. Entries on their way across that day use it up.
  const carried: Line[] = [], settled: Line[] = [];
  let old = bankOpening === null || booksOpening === null ? 0 : booksOpening - bankOpening;
  const isEarly = new Set(early);
  const carry = (x: Line, ...y: Line[]) => {
    carried.push(x); old -= y.some((e) => isEarly.has(e)) ? sum(y.filter((e) => isEarly.has(e)).map((e) => e.row)) : x.row.amount;
    const same = y.every((e) => alike(x, e)), soon = y.every((e) => days(x.row.date, e.row.date) <= LATE || numbered(x, e));
    // The books of last month can hold a mistake too, so what is not plain here needs a yes as it does anywhere else.
    if (y.length > 1 || !soon) match(groups, [x], y, soon && same); else if (y.length && !same) match(loose, [x], y, true); else if (y.length) pair(x, y[0]!); else take(x);
  };
  const fits = (n: number) => Math.sign(n) === Math.sign(old) && Math.abs(n) <= Math.abs(old);

  let far: Line[] | undefined;
  const elsewhere = () => (far ??= linesOf(bank.rows.filter((r) => r.date < from || r.date > to), "bank"));
  // What a person put together comes before every rule.
  for (const id of settings.joined ?? []) {
    const x = b.find((e) => !e.used && id.startsWith(`${e.key} + `)), y = x && l.find((e) => !e.used && id === idOf([x], [e]));
    // In a month by itself, one of the two may lie in another month.
    const e = x && !y ? early.find((z) => !z.used && z.row.amount === x.row.amount && id === idOf([x], [z])) : undefined, w = x ? undefined : l.find((z) => !z.used && id.endsWith(` + ${z.key}`)), p = w && elsewhere().find((z) => z.row.amount === w.row.amount && id === idOf([z], [w]));
    if (x && e) { carried.push(x); old -= x.row.amount; match(groups, [x], [e], true); groups.at(-1)!.hand = true; }
    else if (w && p && p.row.date < from) { take(w); settled.push(w); old += w.row.amount; }
    else if (w && p) waiting.add(w.key);
    if (!x || !y) continue;
    if (x.row.amount !== y.row.amount) add("amount", x.row.amount - y.row.amount, [x], [y]);
    else { match(groups, [x], [y], true); groups.at(-1)!.hand = true; }
  }

  // A wage entered days after the bank paid the one before it may be the next one, with this one missing. So near the end a
  // person has to say, unless the books were clearly filled in on one day.
  const often = new Map<string, number>();
  const nextOne = (x: Line, y: Line) => {
    if (y.row.date <= x.row.date || days(x.row.date, y.row.date) <= 2 || days(y.row.date, to) >= LATE) return false;
    const k = `${x.row.amount}|${y.row.description}`;
    if (!often.has(k)) often.set(k, bank.rows.filter((e) => e.amount === x.row.amount && (samePayee(e.description, y.row.description) || sameNumber(e.description, y.row.description))).length);
    // Two are enough to repeat when the days between are too many for a payment that was only entered late.
    return often.get(k)! > (days(x.row.date, y.row.date) > CLOSE ? 1 : 2) && l.filter((e) => e.row.amount === y.row.amount && e.row.date === y.row.date && alike(x, e)).length < 2;
  };

  // 1. Payments that repeat, such as weekly wages: those entered last month are the first to reach the bank this month.
  // Money the other way that crossed the same day would hide them, so what can only come from last month is left out of the sum.
  const inBank = byAmount(b), inBooks = byAmount(l);
  const single = (amount: number, list: Line[]) => { const only = inBank.get(amount); return only?.length === 1 && !inBooks.has(amount) && list.some((y) => days(only[0]!.row.date, y.row.date) <= LATE && alike(only[0]!, y)); };
  const others = sum([...byAmount(early)].filter(([amount, list]) => single(amount, list)).map(([, list]) => list[0]!.row));
  for (const [amount, list] of byAmount(early)) {
    const left = old - others, k = Math.sign(amount) === Math.sign(left) && left % amount === 0 ? left / amount : 0, mine = b.filter((x) => !x.used && x.row.amount === amount).slice(0, k), theirs = list.slice(-k);
    if (k && mine.length === k && theirs.length === k && mine.every((x, i) => days(x.row.date, theirs[i]!.row.date) <= LATE && alike(x, theirs[i]!) && canPair(x, theirs[i]!))) {
      mine.forEach((x, i) => carry(x, theirs[i]!));
      // The rest follow in the same order, so that the ones left over are the newest.
      const rest = l.filter((y) => y.row.amount === amount && alike(mine[0]!, y));
      b.filter((x) => !x.used && x.row.amount === amount && alike(x, theirs[0]!)).forEach((x, i) => { const y = rest[i]; if (y && close(x, y) && canPair(x, y)) { if (nextOne(x, y)) match(groups, [x], [y], false); else pair(x, y); } });
    }
  }

  // Wages entered days before the bank pays them lie as close to the one before. When there is one more in the books than at
  // the bank, and nothing was open at the start, they go in the order of their dates, so that the newest is left.
  const bankBy = byAmount(b);
  for (const [amount, list] of byAmount(l)) {
    const mine = free(bankBy.get(amount) ?? []), theirs = free(list);
    if (mine.length < 3 || theirs.length !== mine.length + 1 || fits(-amount) || days(theirs.at(-1)!.row.date, to) >= LATE) continue;
    if (theirs.every((y) => alike(mine[0]!, y)) && mine.every((x, i) => theirs[i]!.row.date <= x.row.date && close(x, theirs[i]!) && alike(x, theirs[i]!) && canPair(x, theirs[i]!))) mine.forEach((x, i) => pair(x, theirs[i]!));
  }
  // 2. The same amount and payee: within five days, then from before the period, then further apart.
  // Two copies of one entry that go with two payments a week apart: one of them may stand in for a later one, which the books have just after the period.
  const pairsNear: [Line, Line][] = [];
  exact(l, (x, y) => close(x, y) && alike(x, y), (x, y) => { pairsNear.push([x, y]); });
  const justAfter = books.rows.filter((r) => r.date > to && days(r.date, to) <= NEAR);
  const standsIn = (y: Line) => {
    if (!justAfter.some((r) => r.amount === y.row.amount && samePayee(r.description, y.row.description))) return false;
    const copies = pairsNear.filter(([, e]) => e.row.date === y.row.date && e.row.amount === y.row.amount && sameName(e.row.description, y.row.description));
    return copies.length > 1 && copies.some(([p]) => copies.some(([q]) => days(p.row.date, q.row.date) > CLOSE));
  };
  for (const [x, y] of pairsNear) if (nextOne(x, y) || standsIn(y)) match(groups, [x], [y], false); else pair(x, y);
  const carryOver = (ok: (x: Line, y: Line) => boolean) => {
    const list: [Line, Line][] = [];
    exact(early, (x, y) => y.row.date < x.row.date && ok(x, y), (x, y) => { list.push([x, y]); });
    // Money in and money out on their way across that day can cancel out, so this is also looked at when nothing differs.
    const total = sum(list.map(([x]) => x.row)), some = (test: (x: Line, y: Line) => boolean) => { for (const [x, y] of list) if (test(x, y)) carry(x, y); };
    if (total === old && (old || list.every(([x, y]) => days(x.row.date, y.row.date) <= LATE))) return some(() => true);
    if (!old) return;
    // Which of them, then: a few, all but a few, or all when one older entry still waits and makes up the rest.
    const xs = list.map(([x]) => x), few = addingTo(old, xs), but = few ? null : addingTo(total - old, xs), taken = new Set(list.map(([, y]) => y));
    if (few) some((x) => few.includes(x));
    else if (but) some((x) => !but.includes(x));
    else if (list.length && early.some((e) => !e.used && !taken.has(e) && e.row.amount === old - total)) some(() => true);
    else some((x, y) => fits(x.row.amount) || close(x, y));
  };
  // At the bank in the last days before the period and entered inside it. That line must have no other entry, and this entry no line here.
  if (before.length && bank.rows[0]!.date < from) {
    const theirs = byAmount(early), prior = byAmount(linesOf(bank.rows.filter((r) => r.date < from && days(r.date, from) <= OLD), "bank"));
    for (const [amount, mine] of byAmount(l.filter((y) => !y.used && days(y.row.date, from) <= LATE))) {
      const lines = prior.get(amount) ?? [], had = new Set(pairUp(lines, theirs.get(amount) ?? [], (x, y) => days(x.row.date, y.row.date) <= LATE && alike(x, y)).map(([x]) => x));
      for (const y of mine) {
        const x = lines.find((e) => !had.has(e) && days(e.row.date, y.row.date) <= LATE && alike(e, y));
        if (!x || b.some((e) => !e.used && e.row.amount === amount && days(e.row.date, y.row.date) <= LATE && alike(e, y))) continue;
        had.add(x); take(y); settled.push(y); old += y.row.amount;
      }
    }
  }
  // A card or booking service takes its fee first, and the books show the sale and the fee.
  // One fee first, then several, such as one for each sale and a refund.
  const withFee = (x: Line, pool: Line[]) => {
    const way = Math.sign(x.row.amount), taken = pool.filter((y) => Math.sign(y.row.amount) === -way && Math.abs(y.row.amount) <= Math.abs(x.row.amount) * 0.25 && (alike(x, y) || /\b(fees?|charges?|commission)\b/i.test(y.row.description))).sort((p, q) => days(p.row.date, x.row.date) - days(q.row.date, x.row.date)).slice(0, 6);
    const out = new Map<string, Line[]>();
    for (const bits of Array.from({ length: (1 << taken.length) - 1 }, (_, i) => i + 1).sort((p, q) => Number(!!(p & (p - 1))) - Number(!!(q & (q - 1))))) {
      if (out.size && bits & (bits - 1)) break;
      const fees = taken.filter((_, i) => bits & (1 << i)), before = x.row.amount - sum(fees.map((e) => e.row));
      if (Math.abs(before) > Math.abs(x.row.amount) * 1.34) continue;
      const one = pool.find((y) => y.row.amount === before);
      for (const set of one ? [[one]] : setsFor({ ...x, row: { ...x.row, amount: before } }, pool, NEAR)) { const all = [...set, ...fees], name = all.map((e) => `${e.row.amount} ${e.row.description}`).sort().join("|"); if (!out.has(name)) out.set(name, all); }
    }
    return [...out.values()];
  };
  const setsOf = (x: Line, pool: Line[]) => { const sets = setsFor(x, pool, NEAR); return sets.length ? sets : withFee(x, pool); };
  // Sums of several entries that crossed the first day can hide each other, and single payments, so all of it is looked at together.
  if (early.length) {
    const nearEarly = near(early), nearIn = near(l), singles: [Line, Line][] = [], sums: [Line, Line[]][] = [];
    exact(early, (x, y) => y.row.date < x.row.date && alike(x, y) && (days(x.row.date, y.row.date) <= LATE || numbered(x, y)), (x, y) => { singles.push([x, y]); });
    const gone = new Set(singles.flat());
    for (const x of free(b)) {
      if (gone.has(x) || days(x.row.date, from) > LATE) continue;
      const had = nearEarly(x.row.date, NEAR).filter((y) => !gone.has(y)), ok = (set: Line[]) => !apart.has(idOf([x], set)), only = setsOf(x, had).filter(ok);
      // One payout can hold sales of both sides of the first day.
      const sets = only.length || !had.length ? only : setsOf(x, [...had, ...nearIn(x.row.date, NEAR).filter((y) => !gone.has(y))]).filter((set) => ok(set) && set.some((y) => isEarly.has(y)));
      if (sets.length === 1 && sets[0]!.every((y) => alike(x, y))) { sums.push([x, sets[0]!]); for (const y of sets[0]!) gone.add(y); }
    }
    const part = (y: Line[]) => sum(y.filter((e) => isEarly.has(e)).map((e) => e.row)), mixed = sums.filter(([, y]) => !y.every((e) => isEarly.has(e)));
    if (sums.length && sum(singles.map(([x]) => x.row)) + sums.reduce((n, [, y]) => n + part(y), 0) === old) { for (const [x, y] of singles) carry(x, y); for (const [x, y] of sums) carry(x, ...y); }
    else for (const [x, y] of mixed) if (fits(part(y))) carry(x, ...y);
  }
  carryOver((x, y) => alike(x, y) && (days(x.row.date, y.row.date) <= FAR || numbered(x, y)));
  // A bill entered twice last month and typed wrong this month: the copy is not this month's bill.
  const copied = (x: Line, y: Line) => days(x.row.date, y.row.date) > LATE && l.some((e) => e !== y && e.used && e.row.date === y.row.date && e.row.amount === y.row.amount && sameName(e.row.description, y.row.description)) && l.some((e) => !e.used && close(x, e) && (isSlip(x.row.amount, e.row.amount) || Math.abs(x.row.amount - e.row.amount) <= Math.abs(x.row.amount) * 0.1) && alike(x, e));
  // A wage entered twice in a week: the second one would take the place of the next, which the books may have just after the period.
  const extra = (x: Line, y: Line) => days(x.row.date, y.row.date) > CLOSE && l.some((e) => e !== y && e.used && e.row.amount === y.row.amount && days(e.row.date, y.row.date) <= CLOSE && sameName(e.row.description, y.row.description));
  // 4. One line on one side, several on the other. First those where every payee agrees.
  const nearBank = near(b), nearBooks = near(l);
  const group = (bankFirst: boolean, sureOnly: boolean) => {
    const [mine, theirs] = bankFirst ? [b, nearBooks] : [l, nearBank];
    for (const x of free(mine).sort((a, c) => Math.abs(c.row.amount) - Math.abs(a.row.amount))) {
      if (x.used) continue;
      const pool = theirs(x.row.date, NEAR), ids = (set: Line[]) => (bankFirst ? idOf([x], set) : idOf(set, [x]));
      const sets = setsOf(x, pool).filter((set) => !apart.has(ids(set)));
      const set = sets[0], sure = sets.length === 1 && set!.every((y) => alike(x, y));
      if (set && (sure || !sureOnly)) match(groups, bankFirst ? [x] : set, bankFirst ? set : [x], sure);
    }
  };
  group(true, true);
  group(false, true);
  exact(l, (x, y) => days(x.row.date, y.row.date) <= FAR && alike(x, y) && !copied(x, y) && !(days(x.row.date, y.row.date) > LATE && nextOne(x, y)), (x, y) => match(groups, [x], [y], (days(x.row.date, y.row.date) <= LATE && !nextOne(x, y) && !extra(x, y)) || (y.row.date < x.row.date && numbered(x, y))));

  // 3. The same amount within five days, whatever the names say. Then what is left from before the period.
  exact(l, close, (x, y) => match(loose, [x], [y], true));
  carryOver((x, y) => days(x.row.date, y.row.date) <= FAR);
  const earlyNear = near(early);
  for (const x of free(b)) if (old && fits(x.row.amount)) { const set = setsOf(x, earlyNear(x.row.date, NEAR)).find((y) => !apart.has(idOf([x], y))); if (set) carry(x, ...set); }
  if (old && !before.length) {
    const set = addingTo(old, free(b).filter((x) => days(x.row.date, from) <= LATE), true);
    if (set) { for (const x of set) carry(x); doubts.push(`${set.length === 1 ? "One payment was" : `${set.length} payments were`} probably entered in the books before ${from.split("-").reverse().join("/")}, where the export starts. Export from an earlier date to prove it.`); }
  }

  group(true, true);
  group(false, true);

  // 5. The same payee and a figure that looks like a typing slip.
  const slips = (n: number, ok: (x: Line, y: Line) => boolean) => {
    const list = free(b).flatMap((x) => nearBooks(x.row.date, n).filter((y) => ok(x, y) && canPair(x, y)).map((y) => [x, y, likeness(x.row.description, y.row.description), days(x.row.date, y.row.date)] as const));
    for (const [x, y] of list.sort((p, q) => q[2] - p[2] || p[3] - q[3])) if (!x.used && !y.used) add("amount", x.row.amount - y.row.amount, [x], [y]);
  };
  slips(NEAR, (x, y) => alike(x, y) && isSlip(x.row.amount, y.row.amount, true));
  group(true, false);
  group(false, false);

  // 6. The right figure on the wrong side.
  const flippedBooks = byAmount(l);
  for (const x of free(b)) {
    const y = flippedBooks.get(-x.row.amount)?.find((e) => !e.used && close(x, e) && canPair(x, e) && (alike(x, e) || e.row.date === x.row.date));
    if (y) add("sign", x.row.amount - y.row.amount, [x], [y]);
  }

  // At the bank in the days before the only statement there is. Nothing here can show it, but only these entries make up what differed at the start.
  if (old && bank.rows[0]!.date >= from) {
    const set = addingTo(-old, free(l).filter((y) => days(y.row.date, from) <= LATE), true);
    if (set) {
      for (const y of set) { take(y); settled.push(y); old += y.row.amount; }
      doubts.push(set.length === 1 ? `${set[0]!.row.description} was probably at the bank before this statement starts. Add the statement before it to prove that.` : `${set.length} entries of the first days were probably at the bank before this statement starts. Add the statement before it to prove that.`);
    }
  }

  // 7. A line in the books just like one that already has its partner. A few days apart it was entered twice. Up to ten days
  // apart it can also be the next of a payment that repeats, so at the end of the period a person has to say.
  const done = new Map<number, Line[]>();
  for (const y of [...early, ...l]) if (y.used) done.set(y.row.amount, [...(done.get(y.row.amount) ?? []), y]);
  const billOf = (s: string) => /\b(?:inv(?:oice)?|bill|cheque|chq)\W{0,3}(?:no\W{0,2})?0*(\d{2,})\b/i.exec(s)?.[1];
  const maybe = new Set<Line>(), spoken = new Set<Row>();
  // When the next statement is here, it shows whether the entry reached the bank after all.
  const arrived = (y: Line) => {
    if (days(y.row.date, to) > NEAR) return false;
    const same = (r: Row) => r.date > to && r.amount === y.row.amount && days(r.date, y.row.date) <= NEAR && samePayee(r.description, y.row.description);
    const lines = bank.rows.filter(same), own = books.rows.filter((r) => r.date > to && r.amount === y.row.amount && days(r.date, to) <= LATE + NEAR && samePayee(r.description, y.row.description)).length, left = lines.filter((r) => !spoken.has(r));
    if (left.length <= own) return false;
    spoken.add(left[0]!);
    return true;
  };
  for (const y of free(l)) {
    if (waiting.has(y.key)) continue;
    if (arrived(y)) { if (!books.rows.some((r) => r.date > to) && (done.get(y.row.amount) ?? []).some((e) => e.row.date === y.row.date && sameName(e.row.description, y.row.description))) maybe.add(y); continue; }
    const bill = billOf(y.row.description), twins = (done.get(y.row.amount) ?? []).filter((e) => !(bill && billOf(e.row.description) && billOf(e.row.description) !== bill) && days(e.row.date, y.row.date) <= FAR && sameName(e.row.description, y.row.description)).sort((p, q) => days(p.row.date, y.row.date) - days(q.row.date, y.row.date));
    const twin = twins[0], apartBy = twin ? days(twin.row.date, y.row.date) : FAR, atTheEnd = days(y.row.date, to) < LATE;
    const after = twins.every((e) => e.row.date < y.row.date), repeats = new Set(twins.map((e) => e.row.date)).size > 2;
    if (twin && !(repeats && after && atTheEnd) && (apartBy <= NEAR || (apartBy <= LATE && (twins.every((e) => e.row.date > y.row.date) || (!atTheEnd && twins.length === 1))))) add(/\btransfer|\btfr\b/i.test(y.row.description) ? "transfer" : "twice", -y.row.amount, [], [twin, y]);
    if (twin && y.used && atTheEnd && apartBy > 0 && after) causes.at(-1)!.maybe = true;
    else if ((done.get(y.row.amount) ?? []).some((e) => days(e.row.date, y.row.date) <= LATE)) maybe.add(y); // whatever it is called: the same payment is often typed in one way and imported in another
  }

  // 8. The same amount further apart, when there is no other candidate on either side.
  const lonelyBooks = byAmount(l), lonelyBank = byAmount(b);
  exact(l, (x, y) => days(x.row.date, y.row.date) <= FAR && lonelyBooks.get(x.row.amount)!.length === 1 && lonelyBank.get(x.row.amount)!.length === 1, (x, y) => match(groups, [x], [y], false));

  // 9. In the books just after the period ends, unless a later line of the bank accounts for it.
  const later = near(next);
  for (const r of bank.rows) if (r.date > to && days(r.date, to) <= LATE + NEAR) { const y = later(r.date, NEAR).find((e) => e.row.amount === r.amount && samePayee(e.row.description, r.description)); if (y) take(y); }
  const repeating = (x: Line) => done.get(x.row.amount)?.some((e) => alike(x, e)); // then the next one is a payment of its own
  exact(next, (x, y) => days(x.row.date, y.row.date) <= (repeating(x) ? NEAR : LATE) && alike(x, y), (x, y) => add("date", x.row.amount, [x], [y]));

  // 10. Weaker near matches: a small difference, or the only two lines of one payee that week.
  slips(NEAR, (x, y) => Math.sign(x.row.amount) === Math.sign(y.row.amount) && Math.abs(x.row.amount - y.row.amount) <= Math.abs(x.row.amount) * 0.1 && alike(x, y));
  slips(0, (x, y) => isSlip(x.row.amount, y.row.amount));

  // An entry and its own reversal in the books come to nought, and the bank never saw either.
  const voided: Result["voided"] = [], against = byAmount(l), BACK = /\b(void(ed)?|revers(al|ed|e)|cancel(led|lation)?|contra|written back|correction)\b/i;
  for (const y of free(l)) {
    if (y.used || waiting.has(y.key)) continue;
    const z = against.get(-y.row.amount)?.find((e) => !e.used && !waiting.has(e.key) && days(e.row.date, y.row.date) <= FAR && (sameName(e.row.description, y.row.description) || ((BACK.test(e.row.description) || BACK.test(y.row.description)) && samePayee(e.row.description.replace(BACK, " "), y.row.description.replace(BACK, " ")))));
    if (z) { take(y, z); voided.push({ rows: [y.row, z.row], keys: [y.key, z.key] }); }
  }

  // 11. At the bank before the period and entered inside it.
  if (old) {
    const prior = near(linesOf(bank.rows.filter((r) => r.date < from && days(r.date, from) <= FAR), "bank"));
    for (const y of free(l)) {
      if (!old || !fits(-y.row.amount)) continue;
      const x = prior(y.row.date, LATE).find((e) => e.row.amount === y.row.amount && alike(e, y));
      if (!x) continue;
      take(y, x); settled.push(y); old += y.row.amount;
    }
  }

  // 12. What is left stands alone. Entries in a stretch with no statement cannot be judged, so they go with that stretch.
  const quiet: Result["quiet"] = [];
  gaps.forEach((g) => {
    const within = free(l).filter((y) => y.row.date >= g.from && y.row.date <= g.to), id = `gap: ${g.from} ${g.to}`;
    if (!g.difference && !within.length && agreed.has(id)) { quiet.push({ id, from: g.from, to: g.to }); return; }
    add("gap", g.difference - sum(within.map((y) => y.row)), [], within);
    Object.assign(causes.at(-1)!, { id, line: id, ...(!g.difference && !within.length ? { calm: { from: g.from, to: g.to } } : {}) });
  });
  // Several lines before the first or after the last entry were most likely never exported.
  const dates = given.rows.map((r) => r.date).sort(), start = dates[0] ?? from, end = dates.at(-1) ?? from;
  const past = free(b).filter((x) => x.row.date > end), ahead = free(b).filter((x) => x.row.date < start), outside = new Set([past, ahead].flatMap((list) => (dates.length && list.length >= FEW ? list : [])));
  // An entry whose own line is at the bank after the period is the next payment, not this one with a wrong date.
  const nextRows = books.rows.filter((r) => r.date > to && days(r.date, to) <= FAR && !bank.rows.some((x) => x.date > to && x.amount === r.amount && days(x.date, r.date) <= LATE && samePayee(x.description, r.description)));
  const afterwards = byAmount(linesOf(nextRows, "books"));
  for (const x of free(b)) {
    add("missing", x.row.amount, [x], []);
    const c = causes.at(-1)!, since = afterwards.get(x.row.amount)?.find((y) => days(x.row.date, y.row.date) <= FAR && alike(x, y));
    if (outside.has(x)) c.outside = true; else if (since) c.since = since.row.date;
  }
  // Two of the same that both wait may be one payment entered twice.
  const waits = free(l);
  for (const y of waits) if (!waiting.has(y.key) && waits.some((e) => e !== y && e.row.amount === y.row.amount && days(e.row.date, y.row.date) <= LATE && sameName(e.row.description, y.row.description))) maybe.add(y);
  // The same invoice or cheque number and amount as an entry that already has its payment, however long ago.
  for (const y of waits) { const n = billOf(y.row.description); if (n && !waiting.has(y.key) && (done.get(y.row.amount) ?? []).some((e) => billOf(e.row.description) === n)) maybe.add(y); }
  // A payment that already has its line, entered again as its parts, or the parts entered again as one.
  const usedOnes = [...done.values()].flat();
  for (const e of usedOnes) for (const set of setsOf(e, waits.filter((y) => !waiting.has(y.key) && close(e, y) && alike(e, y)))) for (const y of set) maybe.add(y);
  for (const y of waits) if (!waiting.has(y.key) && setsOf(y, usedOnes.filter((e) => close(e, y) && alike(e, y))).length) maybe.add(y);
  // Takings that reach the bank after the period in one sum, perhaps without the fee.
  const joined = new Set<Line>();
  for (const x of linesOf(bank.rows.filter((r) => r.date > to && days(r.date, to) <= LATE + NEAR), "bank")) {
    const set = setsOf(x, [...waits, ...free(next)].filter((y) => !joined.has(y) && y.row.date <= x.row.date && close(x, y))).find((list) => list.every((y) => alike(x, y)));
    for (const y of set ?? []) joined.add(y);
  }
  // A later line of the bank only shows that it arrived when the books have no entry of their own for that line.
  const reached = (y: Line) => {
    const lines = linesOf(bank.rows.filter((r) => r.date > to && r.amount === y.row.amount && days(r.date, y.row.date) <= FAR), "bank");
    return lines.length > pairUp(lines, linesOf(books.rows.filter((r) => r.date > to && r.amount === y.row.amount), "books"), (p, q) => days(p.row.date, q.row.date) <= (q.row.date > p.row.date ? 2 : LATE)).length;
  };
  for (const y of waits) {
    // Lines of the bank after the chosen end can show that it still had not arrived.
    const seen = !joined.has(y) && days(known, y.row.date) > LATE && known > y.row.date && !reached(y);
    const said = waiting.has(y.key), isLate = said || (days(y.row.date, to) < LATE && !seen);
    add(isLate ? "late" : "books", -y.row.amount, [], [y]);
    if (said) causes.at(-1)!.said = true; else if (maybe.has(y)) causes.at(-1)!.maybe = true;
  }

  if (old) {
    // One old entry the bank has not had, such as a cheque nobody paid in, is not a mistake of an earlier time.
    const had = near(linesOf(bank.rows.filter((x) => x.date < from), "bank")), alone = free(early).filter((y) => y.row.amount === old && !had(y.row.date, FAR).some((x) => x.row.amount === old));
    if (alone.length === 1) { const said = waiting.has(alone[0]!.key); add(said ? "late" : "books", -old, [], alone); if (said) causes.at(-1)!.said = true; old = 0; }
  }
  const prior = bank.rows.filter((r) => r.date < from).at(-1)?.date.slice(0, 7);
  if (old) causes.push({ id: "opening", line: `opening ${from}`, kind: "opening", effect: -old, bank: [], books: [], ...(prior && prior < from.slice(0, 7) ? { earlier: prior } : {}), ...(bank.misread ? { misread: true } : {}) });
  const difference = bankClosing === null || booksClosing === null ? null : booksClosing - bankClosing;
  const left = difference === null ? 0 : -difference - causes.reduce((n, c) => n + c.effect, 0);
  if (left) causes.push({ id: "unexplained", line: `unexplained ${from} ${to}`, kind: "unexplained", effect: left, bank: [], books: [] });

  if (bankClosing === null) doubts.push("The bank file has no balances. Type the closing balance from the statement.");
  if (booksClosing === null) doubts.push("The export from your software has no balances. Type the balance it shows.");
  // The export says something else than the person. Both cannot be right, and the export is what everything here is checked against.
  const its = books.closing !== null ? books.closing - sum(books.rows.filter((r) => !upTo(r))) : books.opening !== null ? books.opening + sum(books.rows.filter(upTo)) : null;
  if (typedBooks !== null && its !== null && its !== typedBooks) doubts.push(`You typed ${amount(typedBooks)} as the balance of your software, and the export itself comes to ${amount(its)}. Clear the typed balance, or export the account again.`);
  if (isTurned && !given.opening && bankIn.length < 5) doubts.push("Every amount in your export runs the other way round from the bank. That is normal for some card accounts, but with so few lines it could be a mistake in the books. Add more months to prove it.");
  if (typedBank !== null) doubts.push("The statement's closing balance was typed in, so the statement itself is not proven.");
  if (to > known && days(to, known) > 7) doubts.push(`The last line on the statement is ${days(to, known)} days before the end date you chose. Add the next statement, or choose an earlier date.`);
  const twins = bankIn.length > 2 && bankIn.length === booksIn.length && bankIn.every((x, i) => x.amount === booksIn[i]!.amount && x.date === booksIn[i]!.date && x.description === booksIn[i]!.description);
  if (twins && bank.files.includes(given.file) && bank.files.length === 1) doubts.push("The same file was added on both sides. One has to come from the bank and the other from your software.");
  const copy = !(twins && bank.files.includes(given.file) && bank.files.length === 1) && bank.parts?.find((p, i) => p.rows.length >= FEW && p.rows.length === given.rows.length && p.rows.every((x, n) => x.date === given.rows[n]!.date && x.amount === given.rows[n]!.amount && (p.file === given.file || x.description === given.rows[n]!.description)) && bank.parts!.some((q, j) => j !== i && q.rows[0]!.date <= p.rows.at(-1)!.date && q.rows.at(-1)!.date >= p.rows[0]!.date));
  if (copy) doubts.push(`${copy.file}, among the statements, holds the same lines as the export of your books. If it did not come from the bank, remove it there.`);
  const unsure = groups.filter((g) => !g.sure).length, repeats = causes.filter((c) => c.kind === "late" && c.maybe).length;
  if (unsure) doubts.push(`${unsure === 1 ? "One match is" : `${unsure} matches are`} only a guess from the amounts. Say below whether ${unsure === 1 ? "it belongs" : "they belong"} together.`);
  if (repeats) doubts.push(`${repeats === 1 ? "One entry" : `${repeats} entries`} not at the bank yet may have been entered twice. Say below whether ${repeats === 1 ? "it is" : "they are"} real.`);
  doubts.push(...given.notes);
  const monthEnd = endOfMonth(to), goesOn = !settings.to && !bank.ends && days(monthEnd, to) <= 7 && books.rows.some((r) => r.date > to && r.date <= monthEnd);
  return {
    from, to, bankOpening, bankClosing, booksOpening, booksClosing, difference, groups, loose, pairs, voided, quiet, doubts, causes: sorted(causes),
    carried: carried.map((x) => x.row), settled: settled.map((x) => x.row), matched: b.filter((x) => x.used).length - causes.reduce((n, c) => n + c.bank.length, 0), bank: bankIn, books: booksIn, ...(goesOn ? { monthEnd } : {}), ...(settings.to && last > to ? { goesOn: last } : {}), ...(to === bank.ends ? { printed: true } : {}), ...(twins ? { twins } : {}), ...(typedBooks !== null ? { typedBooks: true } : {}), ...(isTurned ? { turned: true } : {}), ...(bank.misread ? { misread: true } : {}), ...(outside.size ? { short: { first: start, last: end } } : {}),
    proven: difference !== null && !doubts.length && causes.every((c) => c.kind === "late"),
  };
}

const RANK: Kind[] = ["unexplained", "gap", "opening", "missing", "twice", "transfer", "amount", "sign", "account", "date", "books", "late"];
const sorted = (causes: Cause[]) => [...causes].sort((x, y) => RANK.indexOf(x.kind) - RANK.indexOf(y.kind) || Math.abs(y.effect) - Math.abs(x.effect));

/** An entry left over in one account and missing from another of the same client was put in the wrong one. */
export interface Move { /** Where the entry is, and where it belongs. Both are places in the list. */ from: number; to: number; /** The entry, and the line of the bank. */ books: string; bank: string }

/** Looks over all accounts of a client for entries that were put in the wrong one. */
export function findMoves(results: Result[]): Move[] {
  const out: Move[] = [], taken = new Set<string>();
  const missing = results.map((r) => r.causes.filter((c) => c.kind === "missing"));
  const look = (from: number, y: Row, key: string) => {
    for (const [to, list] of missing.entries()) {
      const m = to === from ? undefined : list.find((o) => !taken.has(`${to} ${o.line}`) && o.bank[0]!.amount === y.amount && days(o.bank[0]!.date, y.date) <= CLOSE && (samePayee(o.bank[0]!.description, y.description) || sameNumber(o.bank[0]!.description, y.description)));
      if (!m) continue;
      taken.add(`${to} ${m.line}`); out.push({ from, to, books: key, bank: m.line });
      return;
    }
  };
  results.forEach((r, i) => {
    for (const c of r.causes) if ((c.kind === "books" || c.kind === "late") && !c.said) look(i, c.books[0]!, c.key!);
    for (const v of r.voided) v.rows.forEach((y, n) => look(i, y, v.keys[n]!));
  });
  return out;
}

/** The result of one account, with the entries that belong elsewhere named as such. */
export function withMoves(r: Result, moves: Move[], me: number, names: string[]): Result {
  const gone = new Map(moves.filter((m) => m.from === me).map((m) => [m.books, names[m.to]!])), here = new Map(moves.filter((m) => m.to === me).map((m) => [m.bank, names[m.from]!]));
  if (!gone.size && !here.size) return r;
  const moved = (c: Cause): Cause => {
    const other = c.kind === "missing" ? here.get(c.line) : (c.kind === "books" || c.kind === "late") && !c.said ? gone.get(c.key!) : undefined;
    return other === undefined ? c : { ...c, kind: "account", other };
  };
  // An entry and its reversal are no longer a pair when the bank of another account had one of them.
  const split = r.voided.filter((v) => v.keys.some((k) => gone.has(k)));
  const causes = [...r.causes.map(moved), ...split.flatMap((v) => v.rows.map((y, n): Cause => { const key = v.keys[n]!, other = gone.get(key); return { id: `books: ${key}`, line: key, key, kind: other === undefined ? "books" : "account", effect: -y.amount, bank: [], books: [y], ...(other === undefined ? {} : { other }) }; }))];
  return { ...r, voided: r.voided.filter((v) => !split.includes(v)), causes: sorted(causes), proven: r.proven && causes.every((c) => c.kind === "late") };
}
