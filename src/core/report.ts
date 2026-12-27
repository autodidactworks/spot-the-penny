import { noteOf, type Account, type Job } from "./job";
import { toCsv } from "./columns";
import type { Proof, ProofLine } from "./proof";
import { days, type Cause, type Group, type Result } from "./reconcile";
import type { Row } from "./types";
import { day, dayLong, inWords, plural } from "./words";
import { writeXlsx, type Cell, type Sheet } from "./xlsx-write";

export type Status = "Matched" | "To confirm" | "To fix" | "Not at the bank yet" | "From another month";
/** Lines that belong together, or one that stands alone, and why. */
export interface Entry { status: Status; why: string; bank: Row[]; books: Row[]; cause?: Cause; /** For taking the match apart. */ id?: string; hand?: boolean }

const span = (g: Pick<Group, "bank" | "books">) => { const d = [...g.bank, ...g.books].map((x) => x.date).sort(); return days(d[0]!, d.at(-1)!); };
const when = (n: number) => (n ? `${plural(n, "day")} apart` : "same day");

/** Every line of the period, once, with what the tool made of it and by which rule. */
export function everyLine(r: Result): Entry[] {
  const out: Entry[] = [], seen = new Set<Row>();
  const put = (e: Entry) => { for (const x of [...e.bank, ...e.books]) seen.add(x); out.push(e); };
  const kind = (g: Group) => (g.bank.length > 1 ? `${g.bank.length} lines of the bank add up to ${g.books.length > 1 ? `${g.books.length} entries` : "one entry"}` : g.books.length > 1 ? `${g.books.length} entries add up to one line of the bank` : "Same amount");
  for (const { id, bank: x, books: y } of r.pairs) put({ status: "Matched", why: `Same amount and payee, ${when(span({ bank: [x], books: [y] }))}`, bank: [x], books: [y], id });
  for (const g of r.groups) put({ status: g.sure ? "Matched" : "To confirm", why: `${g.hand ? "Put together by hand" : kind(g)}, ${when(span(g))}`, bank: g.bank, books: g.books, id: g.id, ...(g.hand ? { hand: true } : {}) });
  for (const g of r.loose) put({ status: "Matched", why: `Same amount, ${when(span(g))}. The names differ`, bank: g.bank, books: g.books, id: g.id });
  for (const { rows: [x, y] } of r.voided) put({ status: "Matched", why: "An entry and its reversal in the books. The bank had neither", bank: [], books: [x, y] });
  for (const c of r.causes) {
    const books = c.kind === "twice" || c.kind === "transfer" ? c.books.slice(-1) : c.books;
    if (c.bank.length || books.length) put({ status: c.kind === "late" ? "Not at the bank yet" : "To fix", why: inWords(c).title, bank: c.bank, books, cause: c });
  }
  for (const x of r.bank) if (!seen.has(x)) put({ status: "From another month", why: `Entered in the books before ${dayLong(r.from)}`, bank: [x], books: [] });
  for (const x of r.books) if (!seen.has(x)) put({ status: "From another month", why: `At the bank before ${dayLong(r.from)}`, bank: [], books: [x] });
  const first = (e: Entry) => (e.bank[0] ?? e.books[0])!.date;
  return out.map((e, i) => [e, i] as const).sort(([a, i], [b, j]) => first(a).localeCompare(first(b)) || i - j).map(([e]) => e);
}

/** Lines whose names, dates or amounts hold every word that was typed. */
export function search(list: Entry[], words: string, status: Status | ""): Entry[] {
  const all = words.toLowerCase().replace(/[£,]/g, "").split(/\s+/).map((w) => w.replace(/^[-−+](?=\d)/, "")).filter(Boolean);
  return list.filter((e) => (!status || e.status === status) && (!all.length || (() => {
    const text = [...e.bank, ...e.books].map((x) => `${x.description} ${day(x.date)} ${uk(x.date)} ${(Math.abs(x.amount) / 100).toFixed(2)}`).join(" ").toLowerCase(), parts = text.split(/\s+/);
    // A figure has to stand at the start of a word, so that 11 finds the 11th and not every line of November.
    return all.every((w) => (/^\d/.test(w) ? parts.some((p) => p.startsWith(w)) : text.includes(w)));
  })()));
}

const head = (...t: string[]): Cell[] => t.map((bold) => ({ bold }));
const money = (pence: number | undefined): Cell => (pence === undefined ? null : { pence });
const date = (d: string | undefined): Cell => (d ? { day: d } : null);
const names = (rows: Row[]) => rows.map((x) => x.description).join(" + ");
const total = (rows: Row[]) => (rows.length ? rows.reduce((n, x) => n + x.amount, 0) : undefined);

/** The whole check as an Excel workbook: the summary, what to fix, every line with its reason, and what was done. */
export function workbookOf({ proof, result: r, account, log }: { proof: Proof; result: Result; account: Account; log: Job["log"] }): Uint8Array {
  // Sums are real formulas, so a figure changed by hand carries through. The first figure is on line 4.
  const at = (is: ProofLine["is"]) => { const i = proof.lines.findIndex((l) => l.is === is); return i < 0 ? 0 : i + 4; }, now = at("now"), after = at("after"), last = after || now;
  const sum = (l: ProofLine) => (l.pence === null ? null : l.is === "after" ? `SUM(B${now}:B${after - 1})` : l.is === "left" ? `B${last}-B${at("bank")}` : null);
  const figures = proof.lines.map((l): Cell[] => { const formula = sum(l), bold = !!l.bold; return [bold ? { bold: l.text } : l.text, l.pence === null ? l.figure : formula ? { formula, bold, pence: l.pence } : { pence: l.pence, bold }]; });
  const summary: Sheet = { name: "Summary", widths: [90, 18], rows: [[{ bold: proof.title }], [proof.over], [], ...figures, [], ...proof.notes.map((n): Cell[] => [n]), ...proof.signs.map((n): Cell[] => [n]), [proof.small]] };
  const fix: Sheet = { name: "To fix", widths: [32, 40, 14, 14, 14, 14, 14, 60, 14, 40], headed: true, rows: [head("What", "Line", "Effect on the books", "Bank date", "Bank amount", "Books date", "Books amount", "What to do", "Marked fixed", "Note"), ...r.causes.map((c): Cell[] => {
    const w = inWords(c), y = c.books.at(-1);
    return [w.title, w.who, { pence: c.effect }, date(c.bank[0]?.date), money(c.bank[0]?.amount), date(y?.date), money(y?.amount), w.todo, account.fixed.includes(c.id) ? "Yes" : "", noteOf(account, c)];
  }), ...(r.causes.length ? [[], [{ bold: "All together" }, "", { formula: `SUM(C2:C${r.causes.length + 1})`, bold: true, pence: r.causes.reduce((n, c) => n + c.effect, 0) }] satisfies Cell[]] : [])] };
  const lines: Sheet = { name: "Every line", widths: [20, 48, 13, 44, 14, 13, 44, 14], headed: true, rows: [head("Status", "Why", "Bank date", "On the statement", "Bank amount", "Books date", "In the books", "Books amount"), ...everyLine(r).map((e): Cell[] => [e.status, e.why, date(e.bank[0]?.date), names(e.bank), money(total(e.bank)), date(e.books[0]?.date), names(e.books), money(total(e.books))])] };
  const history: Sheet = { name: "History", widths: [20, 110], headed: true, rows: [head("When (UTC)", "What was done"), ...(log ?? []).map((e): Cell[] => [e.at.slice(0, 16).replace("T", " "), e.what])] };
  return writeXlsx([summary, fix, lines, history]);
}

// A spreadsheet runs a cell of a CSV file that starts with one of these, so text gets a mark in front.
const safe = (t: string) => (/^[=+\-@\t\r]/.test(t) ? `'${t}` : t);
const plain = (pence: number | undefined) => (pence === undefined ? "" : (pence / 100).toFixed(2));
const uk = (d: string | undefined) => (d ? d.split("-").reverse().join("/") : "");

/** Everything to put right in the books, one line each, to work through beside the software. */
export function correctionsCsv(r: Result, account: Account): string {
  return `\uFEFF${toCsv([["What", "Payee", "What to do", "Date in the books", "Amount in the books", "Date at the bank", "Amount at the bank", "Effect on the balance", "Note"], ...r.causes.filter((c) => c.kind !== "late").map((c) => {
    const w = inWords(c), y = c.kind === "missing" ? undefined : c.books.at(-1);
    return [w.title, safe(w.who), w.todo, uk(y?.date), plain(y?.amount), uk(c.bank[0]?.date), plain(c.bank[0]?.amount), plain(c.effect), safe(noteOf(account, c))];
  })])}\r\n`;
}
export const missingOf = (r: Result) => r.causes.filter((c) => c.kind === "missing" && !c.outside).map((c) => c.bank[0]!).sort((a, b) => a.date.localeCompare(b.date));
/** The lines the bank has and the books do not, in the three columns most software asks for. */
export const missingCsv = (r: Result) => `${toCsv([["Date", "Description", "Amount"], ...missingOf(r).map((x) => [uk(x.date), safe(x.description), plain(x.amount)])])}\r\n`;

/** An empty form for doing it by hand, with the sums already in it. */
export function template(): Uint8Array {
  const lines = 30, list = (title: string, note: string): Sheet => ({ name: title, widths: [14, 50, 16], rows: [[{ bold: title }], [note], head("Date", "Description", "Amount"), ...Array.from({ length: lines }, (): Cell[] => [])] });
  const sum = (sheet: string): Cell => ({ formula: `SUM('${sheet}'!C4:C${3 + lines})` });
  return writeXlsx([
    { name: "Reconciliation", widths: [62, 18], rows: [
      [{ bold: "Bank reconciliation" }], ["Client"], ["Account"], ["Last day"], [],
      ["Balance on the bank statement"], ["Add: in the books and not at the bank yet (payments out as minus)", sum("Not at the bank yet")], [{ bold: "The bank, corrected" }, { formula: "B6+B7", bold: true }], [],
      ["Balance in the books"], ["Add: at the bank and missing from the books (payments out as minus)", sum("Missing from the books")], ["Add: mistakes in the books (what to add to the balance)", sum("Mistakes in the books")], [{ bold: "The books, corrected" }, { formula: "B10+B11+B12", bold: true }], [],
      [{ bold: "Difference. It has to be nought" }, { formula: "ROUND(B13-B8,2)", bold: true }], [], ["Prepared by"], ["Reviewed by"],
    ] },
    list("Not at the bank yet", "Entries of the books the bank has not had by the last day. Money in as plus, money out as minus."),
    list("Missing from the books", "Lines of the statement that are not in the books, such as fees and interest."),
    list("Mistakes in the books", "Doubled or mistyped entries. The amount is what the balance changes by when you correct it."),
  ]);
}

/** One line about a cause for people who only see the list. */
