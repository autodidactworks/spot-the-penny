import { corrections, noteOf, signsOf, type Account } from "./job";
import type { Logo } from "./practice";
import type { Row } from "./types";
import type { Cause, Result } from "./reconcile";
import { amount, change, day, dayLong, inWords, plural } from "./words";

export interface ProofLine { text: string; figure: string; /** The same figure for a spreadsheet, or null when it is not known. */ pence: number | null; bold?: boolean; /** The lines a spreadsheet works its sums out from. */ is?: "bank" | "now" | "after" | "left" }
export interface Proof { over: string; title: string; lines: ProofLine[]; notes: string[]; /** Who prepared and reviewed it. */ signs: string[]; small: string; logo?: Logo; /** A short print of everything a signature stands for. Anything else in the proof or the matches gives another one. */ print: string }

function printOf(all: unknown): string {
  const text = JSON.stringify(all);
  let n = 5381;
  for (let i = 0; i < text.length; i++) n = (Math.imul(n, 33) ^ text.charCodeAt(i)) >>> 0;
  return `${text.length.toString(36)}-${n.toString(36)}`;
}

/** The one page that goes into the month-end file. The screen and the PDF both show exactly this. With a logo of one's own it does not name the tool. */
export function proofOf({ client, name, account: a, result: r, today, logo }: { client: string; name: string; account: Account; result: Result; today: string; logo?: Logo | undefined }): Proof {
  const lines: ProofLine[] = [], put = (text: string, pence: number | null, bold = false, is?: ProofLine["is"]) => lines.push({ text, figure: pence === null ? "not known" : amount(pence), pence, bold, ...(is ? { is } : {}) });
  const effect = (text: string, c: Cause) => { const note = noteOf(a, c); lines.push({ text: note ? `${text}. Note: ${note}` : text, figure: change(c.effect), pence: c.effect, bold: false }); };
  const done = corrections(a, r), late = r.causes.filter((c) => c.kind === "late"), open = r.causes.filter((c) => c.kind !== "late");
  put(`Balance on the statement, ${dayLong(r.to)}`, r.bankClosing, false, "bank");
  if (done && done !== "other") {
    put("Balance in the books at the first check", done.closing);
    for (const c of done.done) { const w = inWords(c); effect(`Put right: ${w.who}, ${w.title.toLowerCase()}`, c); }
  }
  put("Balance in the books now", r.booksClosing, true, "now");
  for (const c of late) effect(`Not at the bank yet: ${c.books[0]!.description}, ${day(c.books[0]!.date)}`, c);
  for (const c of open) { const w = inWords(c); effect(`${w.title}: ${w.who}`, c); }
  if (late.length || open.length) put("Balance in the books after these", r.booksClosing === null ? null : r.booksClosing + r.causes.reduce((n, c) => n + c.effect, 0), true, "after");
  if (r.proven) put("Left unexplained", 0, true, "left");
  const last = r.bank.at(-1)?.date, list = (rows: Row[]) => rows.map((x) => `${x.description} ${amount(x.amount)}`).join(", ");
  const number = a.statements.find((s) => s.account)?.account, hand = r.groups.filter((g) => g.hand).length, joined = r.groups.length - hand;
  const files = a.statements.filter((s) => s.rows.some((x) => x.date >= r.from && x.date <= r.to)).map((s) => s.file);
  const whole = {
    over: `${name}${number && !name.includes(number) ? `, ${number}` : ""}. ${dayLong(r.from)} to ${dayLong(r.to)}`,
    title: `${client ? `${client}: the` : "The"} books ${r.proven ? "match" : "do not match"} the bank${r.proven ? "" : " yet"}`,
    lines,
    notes: [
      r.proven ? `${plural(r.bank.length, "line")} on the statement ${r.bank.length === 1 ? "was" : "were"} read, and every balance the bank printed adds up. Each one was matched to the books.` : "This check is not finished.",
      `Compared: ${files.length > 6 ? `${files.length} files of the bank` : files.join(", ") || "the statement"} with ${a.ledgers[a.chosen]!.file}.`,
      ...(last && last < r.to && !r.goesOn && !r.printed ? [`The last line on the statement is from ${dayLong(last)}. The end date was chosen by the person who made this check.`] : []),
      ...(r.typedBooks ? ["The balance in the books was typed in by the person who made this check."] : []),
      ...(r.turned ? [`The export writes money in as minus, as many card accounts do, so every amount was turned round. The software itself shows ${r.booksClosing === null ? "the opposite" : amount(r.typedBooks ? a.settings.booksClosing! : -r.booksClosing)}.`] : []),
      ...(r.twins ? ["Both files hold exactly the same lines and names. That is normal for books filled from a bank feed."] : []),
      ...(r.loose.length ? [`${plural(r.loose.length, "line was", "lines were")} matched by amount and date only, because the names differ.`] : []),
      ...(joined ? [`${plural(joined, "match joins", "matches join")} several lines, or lines some days apart.`] : []),
      ...(hand ? [`${plural(hand, "match was", "matches were")} made by hand.`] : []),
      ...(r.voided.length ? [`Entered in the books and taken back there, so the bank had neither: ${r.voided.map(({ rows: [x, y] }) => `${x.description} ${amount(x.amount)} and ${amount(y.amount)}`).join(", ")}.`] : []),
      ...(r.carried.length ? [`Entered in the books before ${dayLong(r.from)} and at the bank after it: ${list(r.carried)}.`] : []),
      ...(r.settled.length ? [`At the bank before ${dayLong(r.from)} and entered in the books after it: ${list(r.settled)}.`] : []),
      ...r.quiet.map((q) => `No statement covers ${dayLong(q.from)} to ${dayLong(q.to)}. The person who made this check said that nothing happened then.`),
      ...r.doubts.map((d) => d.replace(/ Say below .*$/, "")),
    ],
  };
  const row = (x: Row) => [x.date, x.amount, x.description], print = printOf([whole, r.pairs.map((p) => p.id), r.groups.map((g) => [g.id, g.sure]), r.loose.map((g) => g.id), r.voided.map((v) => v.keys), r.causes.map((c) => [c.id, c.kind]), r.bank.map(row), r.books.map(row)]);
  return {
    ...whole, print,
    signs: signsOf(a, r, print).filter((s) => !s.old).map((s) => `${s.as === "prepared" ? "Prepared" : "Reviewed"} by ${s.by}, ${dayLong(s.on)}`),
    small: `Checked ${logo ? "" : "with Spot the Penny "}on ${dayLong(today)}. This compares the bank statement with the books. It is not an audit.`,
    ...(logo ? { logo } : {}),
  };
}
