import { iso, isDate } from "./dates";
import { NeedsColumns } from "./columns";
import { britishFigures, splitCsv } from "./csv";
import type { Row } from "./types";

/** One bank account as the accounting software has it. Money into the account is positive, as on a statement. */
export interface Ledger {
  file: string;
  /** The heading of the account in the export, when it has one. */
  account: string | null;
  opening: number | null;
  closing: number | null;
  rows: Row[];
  notes: string[];
}

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
/** A figure from a spreadsheet cell: 12.5, (12.50), £1,200.00, 12.50 CR. Null when there is none, undefined when it cannot be read. */
export function figure(cell: string | undefined): number | null | undefined {
  const raw = (cell ?? "").trim();
  if (!raw || /^[-–—]$/.test(raw)) return null;
  if (/[€$₹]/.test(raw)) return undefined;
  const t = raw.replace(/[−–]/g, "-").replace(/GBP|£|\s/gi, "").toUpperCase();
  const m = /^(\()?([-+])?(\()?(\d{1,3}(?:,\d{3})+|\d*)(\.(?:\d{1,2}|\d{4,}))?\)?(-|CR|DR)?$/.exec(t);
  // 1.234 is left out: some computers write a thousand that way.
  if (!m || (!m[4] && !m[5])) return undefined;
  const pence = Math.round(Number(`${m[4]!.replace(/,/g, "") || "0"}${m[5] ?? ""}`) * 100);
  return m[1] || m[3] || m[2] === "-" || m[6] === "-" || m[6] === "CR" ? -pence : pence;
}

type Order = "day" | "month";
/** Reads a whole cell as a date. Text after the date other than a time means it is not one. */
function dateOf(cell: string, order: Order): string | null {
  const t = cell.trim().replace(/^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+/i, "").replace(/[ T]\d{1,2}:\d\d(:\d\d)?.*$/, "");
  const year = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t), found = "";
  if (m) found = iso(Number(m[1]), Number(m[2]), Number(m[3]));
  else if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/.exec(t))) found = order === "day" ? iso(year(m[3]!), Number(m[2]), Number(m[1])) : iso(year(m[3]!), Number(m[1]), Number(m[2]));
  else if ((m = /^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3})[a-z]*\.?,?[\s-]+'?(\d{4}|\d{2})$/i.exec(t))) found = iso(year(m[3]!), MONTHS.indexOf(m[2]!.toLowerCase()) + 1, Number(m[1]));
  else if ((m = /^([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/i.exec(t))) found = iso(Number(m[3]), MONTHS.indexOf(m[1]!.toLowerCase()) + 1, Number(m[2]));
  return isDate(found) ? found : null;
}

interface Columns { /** Says for each line whether it is money in or out, next to an amount without a sign. */ side: number; currency: number; date: number; account: number; amount: number; into: number; out: number; balance: number; words: number[]; width: number }

function columnsOf(row: string[]): Columns | null {
  const head = row.map((h) => h.toLowerCase().replace(/[()£*.]|\bgbp\b/g, "").replace(/\s+/g, " ").replace(/[\s-]+$/, "").trim());
  const find = (...options: RegExp[]) => { for (const re of options) { const i = head.findIndex((h) => re.test(h)); if (i >= 0) return i; } return -1; };
  const all = (re: RegExp) => head.flatMap((h, i) => (re.test(h) ? [i] : []));
  const date = find(/^(transaction |txn |trans |posting |payment )?date$/);
  // In the books, a debit to the bank is money coming in. A bank's own file uses the words the other way round.
  const into = find(/^debit( amount| value)?$/, /^debit source$/, /^(deposits?|money in|received|receipts?|paid in|increase|inflow)$/);
  const out = find(/^credit( amount| value)?$/, /^credit source$/, /^(payments?|withdrawals?|money out|spent|paid out|decrease|outflow)$/);
  // With the tax in a column of its own, the bank has the figure that includes it.
  const taxed = head.some((h) => /^(vat|tax)( amount)?$/.test(h));
  const amount = find(...(taxed ? [/^gross( amount| value)?$/, /^total( amount)?$/] : []), /^(amount|value|total|debit\/credit( value)?)$/, /^gross( amount| value)?$/, /^net( amount| value)?$/);
  if (date < 0 || (amount < 0 && (into < 0 || out < 0))) return null;
  const pair = into >= 0 && out >= 0, side = pair ? -1 : head.findIndex((h, i) => i !== amount && /^(transaction |tran )?type$|^(debit ?\/ ?credit|credit ?\/ ?debit|d ?\/ ?c|dr ?\/ ?cr|cr ?\/ ?dr)$/.test(h));
  return {
    // Next to a column in pounds, or an exchange rate, the currency is that of the bill and not of the figures read here.
    side, currency: head.some((h) => /\bsource$|^foreign|^exchange rate$/.test(h)) || row.some((h, i) => [amount, into, out].includes(i) && /\bgbp\b|£/i.test(h)) ? -1 : find(/^((payment|account|transaction) )?(currency|ccy)( code)?$/), date, account: find(/^(account|account name|bank account|distribution account)$/), amount: pair ? -1 : amount, into: pair ? into : -1, out: pair ? out : -1,
    balance: find(/^(running |account |closing )?balance$/),
    words: [...all(/^(name|contact|contact name|payee|customer|supplier|vendor|to\/from|paid to|received from)$/), ...all(/^(description|details|memo|memo\/description|narrative|narration|particulars|transaction)$/), ...all(/^(reference|ref|ref no|num|no|number|cheque no|check no)$/)],
    width: row.length,
  };
}

const OPENING = /^(opening|beginning|starting) balance|^balance (brought|b\/?f)|^(brought forward|b\/f)/i;
const CLOSING = /^(closing|ending) balance|^balance (carried|c\/?f)|^(carried forward|c\/f)/i;
const TOTAL = /^(sub)?total\b|^net movement/i;

/** Joins the parts of a description, leaving out one that another already says. */
const join = (parts: string[]) => parts.filter((p, i) => p && !parts.some((q, j) => j !== i && q.toLowerCase().includes(p.toLowerCase()) && (q.length > p.length || j < i))).join(" ");

interface Draft { account: string | null; /** What the opening line says as an entry, next to its running balance. */ entry?: number | null; /** What the Account column says on each row, when there is one. */ of: string[]; opening: number | null; closing: number | null; rows: Row[]; undated: number; /** Lines with a date and a name but no amount, and lines in another currency. */ empty: number; foreign: number }

/** Text files use commas, tabs or semicolons. The one that gives a line of headings is right. */
export const tableOf = (text: string): string[][] => {
  const tables = [",", "\t", ";"].map((c) => { try { return splitCsv(text, c); } catch { return []; } });
  return britishFigures(tables.find((t) => t.slice(0, 40).some((r) => columnsOf(r))) ?? splitCsv(text));
};

/** The first sheet that holds entries. Some workbooks begin with a page of notes. */
export function parseSheets(sheets: string[][][], file: string): Ledger[] {
  const good = sheets.filter((t) => t.slice(0, 40).some((r) => columnsOf(r))), list = parseLedger(good[0] ?? sheets[0]!, file);
  return good.length > 1 ? list.map((l) => ({ ...l, notes: [...l.notes, `${file} has ${good.length} sheets with entries, and only the first was read. Put them in one sheet, or save a file with one sheet.`] })) : list;
}

/**
 * Reads an export of one or more accounts. Xero, QuickBooks and others put a title above the headings, the account's name
 * on a line by itself, and balances and totals between the entries. What a line is follows from what is filled in on it.
 */
export function parseLedger(table: string[][], file: string): Ledger[] {
  const at = table.slice(0, 40).findIndex((r) => columnsOf(r));
  if (at < 0) throw new NeedsColumns("No headings for a date and an amount were found. Export the bank account's transactions with a Date column, and either Amount or Debit and Credit.", table);
  // Xero can also export what it got from the bank. Checked against the bank, that would always match.
  const says = (r: string[], re: RegExp) => r.some((c) => re.test(c.trim()));
  if (says(table[at]!, /^date imported into xero$/i) || (says(table[at]!, /^reconciled$/i) && says(table[at]!, /^source$/i)) || table.slice(0, at).some((r) => says(r, /^bank reconciliation( summary| report)?$/i)))
    throw new Error("This is a bank reconciliation report, which repeats the lines of the bank. Export the entries of the books instead: in Xero that is the Account Transactions report.");
  const cols = columnsOf(table[at]!)!, body = table.slice(at + 1);

  // One day above 12 settles which way round the whole file writes its dates.
  const slashed = body.flatMap((r) => { const m = /^(\d{1,2})[/.-](\d{1,2})[/.-]\d{2,4}/.exec(r[cols.date] ?? ""); return m ? [[Number(m[1]), Number(m[2])] as const] : []; });
  const dayFirst = slashed.some(([a]) => a > 12), monthFirst = slashed.some(([, b]) => b > 12);
  if (dayFirst && monthFirst) throw new Error("Some dates in this file have the day first and others the month first, so none can be trusted. Export it again with one date format.");
  if (dayFirst || monthFirst || !slashed.length) return read(cols, body, at, file, monthFirst ? "month" : "day");
  // Both ways are possible. The statement decides later which one fits, and until then the day comes first, as in the UK.
  const day = read(cols, body, at, file, "day"), month = read(cols, body, at, file, "month");
  const named = (list: Ledger[], how: string) => list.map((l) => ({ ...l, account: `${l.account ? `${l.account}, ` : ""}dates read as ${how} first` }));
  return slashed.every(([a, b]) => a === b) ? day : [...named(day, "day"), ...named(month, "month")];
}

/** Words and Sage codes for money in and money out. In the books a debit to the bank is money in. */
const SIDES: [RegExp, RegExp][] = [
  [/^(d|dr|debit)$/i, /^(c|cr|credit)$/i],
  [/^(br|vr|cr|sr|sa|jd)$/i, /^(bp|vp|cp|pp|pa|jc)$/i],
  [/^(receipts?|deposits?|money in|receive money|received|income|in)$/i, /^(payments?|withdrawals?|money out|spend money|spent|expenses?|out|cheque|check|bill payment.*)$/i],
];
/** Which way each line goes, when no amount has a minus and the type column has both kinds. Null when the amounts already say it. */
function sidesOf(cols: Columns, body: string[][]): ((r: string[]) => 1 | -1) | null {
  if (cols.side < 0) return null;
  const lines = body.filter((r) => figure(r[cols.amount]) && r[cols.side] && r[cols.date]);
  if (lines.some((r) => figure(r[cols.amount])! < 0)) return null;
  const set = SIDES.find(([a, b]) => lines.every((r) => a.test(r[cols.side]!) || b.test(r[cols.side]!)) && lines.some((r) => a.test(r[cols.side]!)) && lines.some((r) => b.test(r[cols.side]!)));
  return set ? (r) => (set[1].test(r[cols.side] ?? "") ? -1 : 1) : null;
}

function read(cols: Columns, body: string[][], at: number, file: string, order: Order): Ledger[] {
  const drafts: Draft[] = [];
  let now: Draft = { account: null, opening: null, closing: null, rows: [], of: [], undated: 0, empty: 0, foreign: 0 };
  const open = (account: string | null) => { if (now.rows.length || now.opening !== null) drafts.push(now); now = { account, opening: null, closing: null, rows: [], of: [], undated: 0, empty: 0, foreign: 0 }; };
  let unread = 0, first = 0;
  const way = sidesOf(cols, body);
  for (const [i, r] of body.entries()) {
    if (columnsOf(r)) continue; // headings printed again
    const filled = r.filter(Boolean);
    if (!filled.length) continue;
    const label = r.find((c, i) => c && (!r[cols.date] || cols.words.includes(i) || c === filled[0]) && (OPENING.test(c) || CLOSING.test(c) || TOTAL.test(c)));
    const figures = cols.amount >= 0 ? [figure(r[cols.amount])] : [figure(r[cols.into]), figure(r[cols.out])];
    const balance = cols.balance >= 0 ? figure(r[cols.balance]) : null;
    const net = figures.some((f) => f === undefined) ? undefined : figures.every((f) => f === null) ? null : cols.amount >= 0 ? figures[0]! * (way ? way(r) : 1) : (figures[0] ?? 0) - (figures[1] ?? 0);
    const date = dateOf(r[cols.date] ?? "", order);
    const named = net || cols.words.some((w) => r[w] && !OPENING.test(r[w]) && !CLOSING.test(r[w]) && !TOTAL.test(r[w]));
    if (label && (!date || !named || /^((opening|beginning|starting|closing|ending) balance|(balance )?(brought|carried) forward|(balance )?[bc]\/?f)$/i.test(label))) {
      const value = balance ?? net ?? null;
      if (OPENING.test(label)) { if (now.rows.length) open(now.account); now.opening = value; now.entry = net ?? null; }
      else if (CLOSING.test(label)) now.closing = value;
      continue;
    }
    if (!date) {
      // A line with one thing on it is the name of the account that follows.
      if (filled.length === 1 && net === null) { if (!cols.words.includes(r.findIndex(Boolean)) && !/^\(?accrual|cash basis|^\w+day,/i.test(filled[0]!)) open(filled[0]!); continue; }
      if (net) now.undated++;
      if (r[cols.date] && (net || net === undefined)) { unread++; first ||= at + i + 2; }
      continue;
    }
    if (net === undefined || balance === undefined) { unread++; first ||= at + i + 2; continue; }
    if (net === null && named && balance === null && !r.some((c) => /\b(void(ed)?|cancell?ed|nil)\b/i.test(c))) now.empty++;
    if (net === null || net === 0) continue;
    if (cols.currency >= 0 && r[cols.currency] && !/^(gbp|£|pounds?( sterling)?)$/i.test(r[cols.currency]!)) { now.foreign++; continue; }
    now.of.push(cols.account >= 0 ? (r[cols.account] ?? "") : "");
    now.rows.push({ date, description: join(cols.words.map((w) => r[w] ?? "")) || "No description", amount: net, balance: balance ?? null });
  }
  open(null);
  if (unread) throw new Error(`${unread === 1 ? "One line has" : `${unread} lines have`} a date or an amount that could not be read, starting at line ${first}, so nothing was added. Only pounds can be read, and an amount like 1.234 could be a thousand or one pound, so write it with two decimals.`);
  const found = drafts.filter((d) => d.rows.length || (d.opening !== null && d.closing !== null));
  if (!found.length) throw new Error("The headings were recognised, but there are no entries under them.");
  const only = found[0]!, names = [...new Set(only.of)].filter(Boolean);
  if (found.length > 1 || names.length < 2) return found.map((d) => finish(d, file));
  // One list for every account. The column can also hold the other side of each entry, so the whole list stays a choice.
  const parts = names.map((account): Draft => ({ account, opening: null, closing: null, of: [], undated: only.undated, empty: only.empty, foreign: only.foreign, rows: only.rows.filter((_, i) => only.of[i] === account) }));
  return [...parts, { ...only, account: "All accounts in the file" }].map((d) => finish(d, file));
}

function finish(d: Draft, file: string): Ledger {
  let rows = d.rows;
  const chain = (list: Row[], sign: 1 | -1) => list.filter((r, i) => i > 0 && r.balance !== null && list[i - 1]!.balance !== null && list[i - 1]!.balance! + sign * r.amount === r.balance).length;
  // The running balance shows which way the list runs, and whether a plain amount means money in or out.
  if (rows.length > 1 && rows[0]!.date >= rows.at(-1)!.date) {
    const back = [...rows].reverse(), runs = Math.max(chain(back, 1), chain(back, -1)), as = Math.max(chain(rows, 1), chain(rows, -1));
    if (runs > as || (runs === as && rows[0]!.date > rows.at(-1)!.date)) rows = back;
  }
  // Which of the two is the wrong way round does not matter here: matching turns the whole ledger if it has to.
  // With one entry there is no run to look at, but an opening line can show both an entry and a balance without its minus.
  const against = rows.length < 2 && !!d.opening && d.entry === -d.opening;
  const turn = against || chain(rows, -1) > chain(rows, 1) ? (n: number | null) => (n === null ? null : -n) : (n: number | null) => n;
  rows = rows.map((r) => ({ ...r, balance: turn(r.balance) }));
  const opening = turn(d.opening), closing = turn(d.closing);
  const linked = rows.length > 0 && chain(rows, 1) >= (rows.length - 1) * 0.9;
  const notes: string[] = [];
  if (d.undated) notes.push(`${d.undated} ${d.undated === 1 ? "line has" : "lines have"} an amount and no date, so ${d.undated === 1 ? "it was" : "they were"} left out. Compare the balances below with your software.`);
  if (d.empty) notes.push(`${d.empty === 1 ? "One line has" : `${d.empty} lines have`} a date and no amount, so ${d.empty === 1 ? "it was" : "they were"} left out. Fill in the amount, or take the line out of the file.`);
  if (d.foreign) notes.push(`${d.foreign === 1 ? "One entry" : `${d.foreign} entries`} in another currency ${d.foreign === 1 ? "was" : "were"} left out. Only pounds can be compared.`);
  rows = rows.map((r, i) => [r, i] as const).sort(([a, i], [b, j]) => a.date.localeCompare(b.date) || i - j).map(([r]) => r);
  return {
    file, account: d.account, rows, notes,
    opening: opening ?? (linked && rows[0]!.balance !== null ? rows[0]!.balance - rows[0]!.amount : null),
    closing: closing ?? (linked ? rows.at(-1)!.balance : null),
  };
}

/** Turns a ledger round when its amounts run the other way, as for a credit card shown as money owed. */
export const turned = (l: Ledger): Ledger => ({
  ...l, opening: l.opening === null ? null : -l.opening, closing: l.closing === null ? null : -l.closing,
  rows: l.rows.map((r) => ({ ...r, amount: -r.amount, balance: r.balance === null ? null : -r.balance })),
});
