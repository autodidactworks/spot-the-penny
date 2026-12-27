import { joinStatements, type Bank } from "./bank";
import { findRepeats } from "./overlap";
import { checkBalances } from "./check";
import { isDate } from "./dates";
import { turned, type Ledger } from "./ledger";
import { sameAccount } from "./match";
import { endOfMonth, findMoves, nameKey, overlap, reconcile, withMoves, type Cause, type Result, type Settings } from "./reconcile";
import { sampleAccount, sampleClients } from "./sample";
import type { Row, Statement } from "./types";

/** What a person says about one last day only: the balances they typed, and what had not reached the bank by then. */
type Said = Pick<Settings, "booksClosing" | "bankClosing" | "waiting">;
/** The first export of the account, kept so the proof can list what was put right since. */
export interface First { ledger: Ledger; /** The balances typed at the time, by last day. */ typed: Record<string, number> }

export interface Account {
  id: number;
  name: string;
  statements: Statement[];
  /** Every account the export holds. The person's bank account is the one at `chosen`. */
  ledgers: Ledger[];
  chosen: number;
  settings: Settings;
  /** What was said about other last days, by day. The end of the statements is "". */
  kept?: Record<string, Said>;
  /** Causes marked as fixed on screen. Only a fresh export proves them. */
  fixed: string[];
  /** What the person wrote about a line, under the line's key, so it stays when that line gets another cause. */
  notes?: Record<string, string>;
  first?: First;
  /** Who prepared and reviewed each period, by "first day last day". */
  signs?: Record<string, Signs>;
}

/** Somebody put their name to a check. It holds for the figures of that moment only, so a print of those is kept with it. */
export interface Sign { by: string; on: string; of: string }
export interface Signs { prepared?: Sign; reviewed?: Sign }

/** One client's check. Each change below returns a new value and leaves the old one alone. */
export interface Job {
  version: 1;
  /** Different for every client. */
  id: string;
  client: string;
  sample?: boolean;
  accounts: Account[];
  nextId: number;
  /** What was done, oldest first. */
  log?: { at: string; what: string }[];
}

const account = (id: number, name: string): Account => ({ id, name, statements: [], ledgers: [], chosen: 0, settings: {}, fixed: [] });
export const newJob = (id: string): Job => ({ version: 1, id, client: "", accounts: [account(1, "")], nextId: 2 });
export function sampleJob(): Job {
  const { name, statements, ledger } = sampleAccount();
  return { version: 1, id: "sample", client: "Harlow Joinery", sample: true, accounts: [{ ...account(1, name), statements, ledgers: [ledger] }], nextId: 2 };
}
/** The clients of the sample. The first is the one on the front page. */
export const sampleJobs = (): Job[] => [sampleJob(), ...sampleClients().map((c): Job => ({ version: 1, id: c.id, client: c.client, sample: true, nextId: c.accounts.length + 1, accounts: c.accounts.map((a, i) => ({ ...account(i + 1, a.name), statements: a.statements, ledgers: [a.ledger] })) }))];
export const isEmpty = (j: Job) => j.accounts.every((a) => !a.statements.length && !a.ledgers.length);

export const changeAccount = (j: Job, id: number, f: (a: Account) => Account): Job => ({ ...j, accounts: j.accounts.map((a) => (a.id === id ? f(a) : a)) });
export const addAccount = (j: Job): Job => ({ ...j, nextId: j.nextId + 1, accounts: [...j.accounts, account(j.nextId, "")] });
export const removeAccount = (j: Job, id: number): Job => { const left = j.accounts.filter((a) => a.id !== id); return left.length ? { ...j, accounts: left } : addAccount({ ...j, accounts: [] }); };
export const nameOf = (a: Account, i: number) => a.name || (a.statements[0]?.account ? `Account ${a.statements[0].account}` : `Account ${i + 1}`);

const sameFile = (a: Statement, b: Statement) => a.account === b.account && a.rows.length === b.rows.length && a.rows.every((r, i) => r.date === b.rows[i]!.date && r.amount === b.rows[i]!.amount && r.description === b.rows[i]!.description);

/** The day of the last line. */
const ends = (list: Statement[]) => list.map((s) => s.rows.at(-1)!.date).sort().at(-1) ?? "";

/**
 * What the person said about the last day goes when that day moves: the typed balances and "not at the bank yet". Without a
 * chosen last day that is the end of the statements. A chosen one is dropped when a statement goes on after it, and chosen
 * dates that no statement reaches any more go too.
 */
function forNewStatements({ settings, statements: had }: Account, statements: Statement[], added?: Statement): Settings {
  const last = ends(statements);
  if (!settings.to && last === ends(had)) return settings;
  const lost = !!settings.from && settings.from > last, goesOn = !!added && !!settings.to && ends(statements.filter((s) => s !== added)) <= settings.to && ends([added]) > settings.to;
  if (settings.to && !lost && !goesOn) return settings;
  const { from, to: _, booksClosing: __, bankClosing: ___, waiting: ____, ...rest } = settings;
  return from && !lost ? { ...rest, from } : rest;
}
/** Balances typed for "the end of the statements" say nothing once that is another day. */
const forgetEnd = (a: Account, statements: Statement[]): Account => { if (!a.kept || ends(statements) === ends(a.statements)) return a; const { "": _, ...kept } = a.kept; return { ...a, kept }; };

/** Adds a statement, or throws with the reason why it does not belong here. */
export function addStatement(a: Account, s: Statement): Account {
  // The same payments again, now with the balances that prove them: this file takes the place of the other.
  const poorer = a.statements.findIndex((x) => x.check.status === "unchecked" && s.check.status === "matched" && sameFile(x, s));
  if (poorer >= 0) return { ...a, statements: a.statements.map((x, i) => (i === poorer ? s : x)) };
  if (a.statements.some((x) => sameFile(x, s))) throw new Error(`${s.file} is already here, so it was not added again.`);
  const other = a.statements.find((x) => x.account && s.account && !sameAccount(x, s));
  if (other) throw new Error(`${s.file} is for the account ${s.account}, and this one is ${other.account}. Add it as another account of this client.`);
  const span = (x: Statement) => [x.rows[0]!.date, x.rows.at(-1)!.date] as const, [from, to] = span(s);
  const crossed = a.statements.find((x) => { const [f, t] = span(x), { found, maybe } = findRepeats([x, s]); return !(x.account && s.account) && f < to && from < t && !found.length && !maybe.length; });
  if (crossed) throw new Error(`${s.file} covers the same days as ${crossed.file} but holds none of the same payments, so it looks like another account, or like the export of your books. Another account of this client gets its own page here, and the export goes in the other box.`);
  const begins = (x: Statement) => x.rows[0]?.date ?? "", statements = [...a.statements, s].sort((x, y) => begins(x).localeCompare(begins(y))), next = { ...forgetEnd(a, statements), statements, settings: forNewStatements(a, statements, s) };
  return { ...next, chosen: bestLedger(next) };
}
export const removeStatement = (a: Account, i: number): Account => { const statements = a.statements.filter((_, j) => j !== i); return { ...forgetEnd(a, statements), statements, settings: forNewStatements(a, statements) }; };

/** The account in the export with the most payments that are on the statements too. */
function bestLedger(a: Account): number {
  const rows = a.statements.flatMap((s) => s.rows);
  if (!rows.length || a.ledgers.length < 2) return a.chosen < a.ledgers.length ? a.chosen : 0;
  const score = a.ledgers.map((l) => Math.max(overlap(rows, l.rows), overlap(rows, turned(l).rows)));
  return score.indexOf(Math.max(...score));
}

/** A file that prints spending as a plain number, turned round by the person. Only without balances, which already say which way it goes. */
export const swapStatement = (a: Account, i: number): Account => ({ ...a, statements: a.statements.map((s, j) => (j === i ? { ...s, rows: s.rows.map((r) => ({ ...r, amount: -r.amount })), notes: (s.notes ?? []).filter((n) => !/spending|Swap in and out/.test(n)) } : s)) });
export const canSwap = (s: Statement) => s.opening === null && s.closing === null && s.rows.every((r) => r.balance === null);

const sameEntries = (a: Ledger, b: Ledger) => a.closing === b.closing && a.opening === b.opening && a.rows.length === b.rows.length && a.rows.every((r, i) => r.date === b.rows[i]!.date && r.amount === b.rows[i]!.amount && r.description === b.rows[i]!.description);
/** Two exports of one account share most of their entries. An export of another account, added by mistake, does not. */
const related = (a: Ledger, b: Ledger) => {
  const count = new Map<string, number>(), key = (r: Row) => `${r.date}|${r.amount}`;
  for (const r of a.rows) count.set(key(r), (count.get(key(r)) ?? 0) + 1);
  const shared = b.rows.filter((r) => { const n = count.get(key(r)) ?? 0; if (n) count.set(key(r), n - 1); return n > 0; }).length;
  return shared * 2 >= Math.min(a.rows.length, b.rows.length);
};
const withoutBooks = (s: Said): Said => { const { booksClosing: _, ...rest } = s; return rest; };

/** The export on screen with the balances typed for it, to look back at later. */
const asFirst = (a: Account): Account["first"] => {
  const ledger = a.ledgers[a.chosen];
  return ledger && { ledger, typed: Object.fromEntries([...Object.entries(a.kept ?? {}).filter(([day]) => day !== (a.settings.to ?? "")), [a.settings.to ?? "", a.settings] as const].flatMap(([day, s]) => (s.booksClosing === undefined ? [] : [[day, s.booksClosing]]))) };
};

/**
 * A new export replaces the old one. The first one is kept, so the proof can say what was put right since. Marks made on
 * screen are cleared, because the new export shows by itself what was fixed. The same entries again change nothing.
 */
export function setLedgers(a: Account, ledgers: Ledger[]): Account {
  const now = a.ledgers[a.chosen], chosen = bestLedger({ ...a, ledgers, chosen: 0 }), added = ledgers[chosen]!;
  if (now && sameEntries(now, added)) return { ...a, ledgers, chosen };
  // A file of another account in between, by mistake, does not lose the first one.
  const mine = asFirst(a), was = [a.first, mine].find((f) => f && related(f.ledger, added)) ?? a.first ?? mine;
  return { ...a, ledgers, chosen, fixed: [], settings: withoutBooks(a.settings) as Settings, ...(a.kept ? { kept: Object.fromEntries(Object.entries(a.kept).map(([d, s]) => [d, withoutBooks(s)])) } : {}), ...(was ? { first: was } : {}) };
}
/** The first export stays, because the corrected one is often added this way too. */
export const removeLedgers = (a: Account): Account => { const first = a.first ?? asFirst(a); return { ...a, ledgers: [], chosen: 0, fixed: [], ...(first ? { first } : {}) }; };
export const chooseLedger = (a: Account, chosen: number): Account => { const { first: _, kept: __, ...rest } = a; return { ...rest, settings: withoutBooks(a.settings) as Settings, chosen, fixed: [] }; };
/** Another last day has its own typed balances and its own "not at the bank yet". Those of the old one are kept for when the person comes back to it. */
export function setSettings(a: Account, s: Settings): Account {
  const clean = (o: object) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  if (!("to" in s) || s.to === a.settings.to) return { ...a, settings: clean({ ...a.settings, ...s }) };
  const { booksClosing, bankClosing, waiting, ...rest } = a.settings, said = clean({ booksClosing, bankClosing, waiting }), kept = { ...a.kept, [a.settings.to ?? ""]: said };
  return { ...a, settings: clean({ ...rest, ...kept[s.to ?? ""], ...s }), kept };
}
const toggled = (list: string[] = [], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
export const toggleFixed = (a: Account, id: string): Account => ({ ...a, fixed: toggled(a.fixed, id) });
/** Taking apart what a person put together only undoes that. */
export const toggleApart = (a: Account, id: string): Account => setSettings(a, a.settings.joined?.includes(id) ? { joined: toggled(a.settings.joined, id) } : { apart: toggled(a.settings.apart, id) });
/** Puts a line of the bank and an entry of the books together, whatever the rules say. */
export const join = (a: Account, bank: string, books: string): Account => { const id = `${bank} + ${books}`; return setSettings(a, { joined: [...(a.settings.joined ?? []).filter((j) => !j.startsWith(`${bank} + `) && !j.endsWith(` + ${books}`)), id], apart: (a.settings.apart ?? []).filter((x) => x !== id) }); };
/** From now on these two names are one payee, for this account. */
export const sameNames = (a: Account, bank: string, books: string): Account => setSettings(a, { names: [...new Set([...(a.settings.names ?? []), nameKey(bank, books)])] });
/** Where the note on a cause is kept: under one of its lines, whatever kind of cause it becomes. */
const noteAt = (a: Account, c: Cause) => (a.notes ? [c.line, ...Object.keys(a.notes).filter((k) => c.id === k || c.id.endsWith(`: ${k}`) || c.id.includes(`: ${k} + `) || c.id.endsWith(` + ${k}`))].find((k) => a.notes![k]) : undefined);
export const noteOf = (a: Account, c: Cause): string => a.notes?.[noteAt(a, c) ?? ""] ?? "";
export const writeNote = (a: Account, c: Cause, text: string): Account => { const at = noteAt(a, c) ?? c.line, { [at]: _, ...notes } = a.notes ?? {}; return { ...a, notes: text.trim() ? { ...notes, [at]: text.replace(/\s+/g, " ").trim().slice(0, 300) } : notes }; };
const periodKey = (r: Result) => `${r.from} ${r.to}`;
/** Puts a name to the period on screen, or takes it away again. `of` is the print of what is signed, see proof.ts. */
export function sign(a: Account, r: Result, as: keyof Signs, by: string, on: string, of: string): Account {
  const { [periodKey(r)]: now = {}, ...others } = a.signs ?? {}, { [as]: _, ...rest } = now, name = by.trim().slice(0, 60);
  return { ...a, signs: { ...others, ...(name || Object.keys(rest).length ? { [periodKey(r)]: { ...rest, ...(name ? { [as]: { by: name, on, of } } : {}) } } : {}) } };
}
/** The names under the period on screen. `old` when something changed after the name was put there. */
export function signsOf(a: Account, r: Result, print: string): { as: keyof Signs; by: string; on: string; old: boolean }[] {
  const now = a.signs?.[periodKey(r)];
  return (["prepared", "reviewed"] as const).flatMap((as) => { const s = now?.[as]; return s ? [{ as, by: s.by, on: s.on, old: s.of !== print }] : []; });
}

/** Lines on the other side that are left over too, the likeliest partner first. For joining two lines by hand. */
export function partnersOf(r: Result, c: Cause): { mine: string; list: { key: string; row: Row }[] } | null {
  const bankKey = (x: Cause) => (x.id.startsWith("missing: ") ? x.id.slice(9) : null), booksKey = (x: Cause) => (x.key && x.books.length ? x.key : null);
  const side = bankKey(c) ? "bank" : booksKey(c) ? "books" : null;
  if (!side) return null;
  const me = side === "bank" ? c.bank[0]! : c.books.at(-1)!, far = (x: Row) => Math.abs(x.amount - me.amount) / 100 + Math.abs(Date.parse(x.date) - Date.parse(me.date)) / 86400000;
  const list = r.causes.flatMap((x) => { const key = side === "bank" ? booksKey(x) : bankKey(x), row = side === "bank" ? x.books.at(-1) : x.bank[0]; return key && row && row.date >= r.from && row.date <= r.to ? [{ key, row }] : []; }).sort((x, y) => far(x.row) - far(y.row));
  return list.length ? { mine: side === "bank" ? bankKey(c)! : booksKey(c)!, list: list.slice(0, 100) } : null;
}
export const agree = (a: Account, ids: string[]): Account => setSettings(a, { agreed: [...new Set([...(a.settings.agreed ?? []), ...ids])] });
export const toggleAgreed = (a: Account, id: string): Account => setSettings(a, { agreed: toggled(a.settings.agreed, id) });
export const toggleWaiting = (a: Account, key: string): Account => setSettings(a, { waiting: toggled(a.settings.waiting, key) });

export interface Checked { account: Account; name: string; bank: Bank | null; result: Result | null }

// Accounts and clients never change, a change makes a new one, so what was worked out for one stays right.
const banks = new WeakMap<Statement[], Bank>(), worked = new WeakMap<Settings, { of: unknown[]; have: Map<string, Result | null> }>(), firsts = new WeakMap<NonNullable<Account["first"]>, { of: unknown[]; was: Result | null }>();
/** Notes, names and marks do not change what matches, so only these parts count. */
const partsOf = (a: Account) => [a.statements, a.ledgers[a.chosen], a.settings, a.kept], same = (x: unknown[], y: unknown[]) => x.every((v, i) => v === y[i]);
const bankOf = (a: Account): Bank | null => { if (!a.statements.length) return null; const have = banks.get(a.statements) ?? joinStatements(a.statements); banks.set(a.statements, have); return have; };
/** One account by itself, for the days in the settings. */
function resultOf(a: Account, days: Pick<Settings, "from" | "to"> = a.settings): Result | null {
  const bank = bankOf(a), ledger = a.ledgers[a.chosen], key = `${days.from ?? ""} ${days.to ?? ""}`, of = partsOf(a), old = worked.get(a.settings), have = old && same(old.of, of) ? old.have : new Map<string, Result | null>();
  worked.set(a.settings, { of, have });
  if (!have.has(key)) have.set(key, bank && ledger ? reconcile(bank, ledger, setSettings(a, { from: days.from, to: days.to }).settings) : null);
  return have.get(key)!;
}

/**
 * Entries put in the wrong account of a client. They are looked for over the whole time of every account, so that the board,
 * a single month and all months together say the same.
 */
const moved = new WeakMap<Job, (i: number, r: Result) => Result>();
function movesOf(j: Job): (i: number, r: Result) => Result {
  const have = moved.get(j);
  if (have) return have;
  const all = j.accounts.map((a, i) => ({ i, r: j.accounts.length > 1 ? resultOf(a, wholeOf(a)) : null })).filter((x): x is { i: number; r: Result } => !!x.r);
  const names = j.accounts.map(nameOf), moves = findMoves(all.map((x) => x.r)).map((m) => ({ ...m, from: all[m.from]!.i, to: all[m.to]!.i }));
  const out = (i: number, r: Result) => withMoves(r, moves, i, names);
  moved.set(j, out);
  return out;
}

/** Works out every account that has both sides, with the entries put in the wrong one. */
export function checkJob(j: Job): Checked[] {
  const across = movesOf(j);
  return j.accounts.map((a, i): Checked => { const r = resultOf(a); return { account: a, name: nameOf(a, i), bank: bankOf(a), result: r && across(i, r) }; });
}

/** The last day the person gave the statements, when that is after their last line. It stays while other months are looked at. */
function chosenEnd(a: Account): string | undefined {
  const line = bankOf(a)?.rows.at(-1)?.date;
  const after = (d: string) => !!line && d > line && d.slice(0, 7) === line.slice(0, 7);
  return after(a.settings.to ?? "") ? a.settings.to : Object.keys(a.kept ?? {}).filter(after).sort().at(-1);
}
export const wholeOf = (a: Account): Pick<Settings, "from" | "to"> => ({ from: undefined, to: chosenEnd(a) });
/** The person takes back the last day they chose, with what was typed for it. */
export const clearEnd = (a: Account): Account => { const end = a.settings.to, next = setSettings(a, { to: undefined }), { [end ?? ""]: _, ...kept } = next.kept ?? {}; return { ...next, kept }; };

/** The months with lines on the statements, and the settings that check only that one. The outer ends stay where the statements or the person put them. */
export function monthsOf(a: Account): { month: string; settings: Pick<Settings, "from" | "to"> }[] {
  const months = [...new Set((bankOf(a)?.rows ?? []).map((r) => r.date.slice(0, 7)))].sort();
  return months.map((month, i) => ({ month, settings: { from: i ? `${month}-01` : undefined, to: i < months.length - 1 ? endOfMonth(`${month}-01`) : chosenEnd(a) } }));
}

/** The difference that is left when the causes marked as fixed are taken off. */
export const leftOver = (r: Result, fixed: string[]) => (r.difference === null ? null : r.difference + r.causes.filter((c) => fixed.includes(c.id)).reduce((n, c) => n + c.effect, 0));

/** In a word or two, how an account or a month stands. */
export const standing = (r: Result) => (r.proven ? "Proven" : r.difference === null ? "Balance needed" : r.causes.some((c) => c.kind !== "late") ? "To fix" : "Not proven");
export interface MonthState { month: string; settings: Pick<Settings, "from" | "to">; state: string; causes: number }
/** Every month of an account by itself, as it stands with what the person said about it. */
export function monthStates(j: Job, i: number): MonthState[] {
  const a = j.accounts[i]!, across = movesOf(j);
  return monthsOf(a).map((m) => {
    const alone = resultOf(a, m.settings);
    if (!alone) return { ...m, state: "No books", causes: 0 };
    const r = across(i, alone);
    return { ...m, state: standing(r), causes: r.causes.filter((c) => c.kind !== "late").length };
  });
}

/** What was put right since the first export, for the days on screen. "other" when more changed than the causes that were listed then. */
export function corrections(a: Account, r: Result): { closing: number; done: Cause[] } | "other" | null {
  if (!a.first || r.booksClosing === null || !a.statements.length) return null;
  const { booksClosing: _, ...settings } = a.settings, typed = a.first.typed[a.settings.to ?? ""], of = partsOf(a), old = firsts.get(a.first);
  const was = old && same(old.of, of) ? old.was : related(a.first.ledger, a.ledgers[a.chosen]!) ? reconcile(bankOf(a)!, a.first.ledger, { ...settings, ...(typed === undefined ? {} : { booksClosing: typed }) }) : null;
  firsts.set(a.first, { of, was });
  if (!was || was.booksClosing === null || was.short) return null;
  const now = new Set(r.causes.map((c) => c.id)), done = was.causes.filter((c) => !now.has(c.id) && c.kind !== "late");
  if (was.booksClosing + done.reduce((n, c) => n + c.effect, 0) !== r.booksClosing) return "other";
  return done.length ? { closing: was.booksClosing, done } : null;
}

// A backup is a file somebody picked, so every part the tool relies on is checked before it replaces anything.
type Data = Record<string, unknown>;
const isRecord = (v: unknown): v is Data => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string";
const isMoney = (v: unknown) => v === null || Number.isSafeInteger(v);
const isTexts = (v: unknown) => Array.isArray(v) && v.every(isText);
const maybe = (v: unknown, ok: (v: unknown) => boolean) => v === undefined || ok(v);
const isRow = (r: unknown) => isRecord(r) && isText(r.date) && isDate(r.date) && Number.isSafeInteger(r.amount) && isText(r.description) && isMoney(r.balance);
const isRows = (v: unknown) => Array.isArray(v) && v.length > 0 && v.every(isRow);
const isStatement = (s: unknown) =>
  isRecord(s) && isText(s.file) && (s.account === null || isText(s.account)) && maybe(s.code, Number.isInteger) && isMoney(s.opening) && isMoney(s.closing) && isRows(s.rows)
  && isRecord(s.check) && ["matched", "mismatch", "unchecked"].includes(s.check.status as string) && Array.isArray(s.check.breaks) && maybe(s.notes, isTexts) && maybe(s.incomplete, (v) => typeof v === "boolean") && maybe(s.period, (p) => Array.isArray(p) && p.length === 2 && p.every((d) => isText(d) && isDate(d)));
const isLedger = (l: unknown) => isRecord(l) && isText(l.file) && (l.account === null || isText(l.account)) && isMoney(l.opening) && isMoney(l.closing) && Array.isArray(l.rows) && l.rows.every(isRow) && isTexts(l.notes);
const isSettings = (s: unknown) =>
  isRecord(s) && [s.from, s.to].every((d) => maybe(d, (v) => isText(v) && isDate(v))) && [s.booksClosing, s.bankClosing].every((n) => maybe(n, Number.isSafeInteger)) && [s.apart, s.agreed, s.waiting, s.joined, s.names].every((t) => maybe(t, isTexts)) && maybe(s.near, (n) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 10);
const isMap = (v: unknown, ok: (v: unknown) => boolean) => isRecord(v) && Object.values(v).every(ok);
const isAccount = (a: unknown) =>
  isRecord(a) && Number.isInteger(a.id) && isText(a.name) && Array.isArray(a.statements) && a.statements.every(isStatement) && Array.isArray(a.ledgers) && a.ledgers.every(isLedger)
  && Number.isInteger(a.chosen) && (a.chosen as number) >= 0 && ((a.chosen as number) < a.ledgers.length || a.chosen === 0) && isSettings(a.settings) && isTexts(a.fixed)
  && maybe(a.kept, (k) => isMap(k, isSettings)) && maybe(a.notes, (n) => isMap(n, isText)) && maybe(a.signs, (s) => isMap(s, (p) => isMap(p, (x) => isRecord(x) && isText(x.by) && isText(x.on) && isDate(x.on) && isText(x.of)))) && maybe(a.first, (f) => isRecord(f) && isLedger(f.ledger) && isMap(f.typed, Number.isSafeInteger));

/** Checks one client out of a file. Throws when any part is wrong. */
export function toJob(j: unknown): Job {
  const good = isRecord(j) && j.version === 1 && isText(j.id) && isText(j.client) && Array.isArray(j.accounts) && j.accounts.length > 0 && j.accounts.every(isAccount) && Number.isInteger(j.nextId)
    && new Set(j.accounts.map((a) => (a as Data).id)).size === j.accounts.length && j.accounts.every((a) => ((a as Data).id as number) < (j.nextId as number))
    && maybe(j.log, (l) => Array.isArray(l) && l.every((e) => isRecord(e) && isText(e.at) && isText(e.what)));
  if (!good) throw new Error("This is not a backup from this tool, or it is damaged.");
  const job = j as unknown as Job;
  // "Adds up" is worked out again and never taken from the file.
  const again = (s: Statement): Statement => { const check = checkBalances(s.rows, s.opening, s.closing); return s.check.status === "matched" && check.status !== "matched" ? { ...s, check } : s; };
  return { ...job, accounts: job.accounts.map((a) => ({ ...a, statements: a.statements.map(again) })) };
}
