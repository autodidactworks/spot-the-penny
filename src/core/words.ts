import { pounds } from "./money";
import type { Cause } from "./reconcile";

const fmt = (o: Intl.DateTimeFormatOptions) => (iso: string) => new Date(iso).toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
export const day = fmt({ day: "numeric", month: "short" });
export const dayLong = fmt({ day: "numeric", month: "long", year: "numeric" });
export const monthLong = fmt({ month: "long", year: "numeric" });
export const plural = (n: number, one: string, many = one + "s") => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
/** £1,200.00 without its sign. */
export const size = (pence: number) => pounds(Math.abs(pence));
/** +£92.80 or −£9.00. */
export const change = (pence: number) => (pence < 0 ? "−" : "+") + size(pence);
export const amount = (pence: number) => (pence < 0 ? "−" : "") + size(pence);

/** A cause in plain words: what it is, the line it is about, and what to do. */
export function inWords(c: Cause): { title: string; who: string; detail: string; todo: string } {
  const x = c.bank[0], y = c.books.at(-1), who = (c.kind === "twice" || c.kind === "transfer" ? y : (y ?? x))?.description ?? "";
  switch (c.kind) {
    case "missing": return { title: x!.amount > 0 ? "Money in, missing from the books" : "Missing from the books", who: x!.description, detail: `${day(x!.date)}, on the statement only.`, todo: c.outside ? "Your export has no entries for these days. Export again before you add anything." : c.since ? `The books have the same payment on ${dayLong(c.since)}. If that is this one, correct its date. If not, add this one.` : "Add it in your software." };
    case "twice": return { title: "Entered twice", who, detail: `${day(y!.date)}. The bank has it once.`, todo: c.maybe ? "Delete one of the two entries, unless the second is a new payment on its way to the bank." : "Delete one of the two entries." };
    case "transfer": return { title: "Transfer entered twice", who, detail: `${day(y!.date)}. It was probably entered from both accounts.`, todo: "Delete one of the two entries." };
    case "amount": return { title: "Typed wrong", who, detail: `${day(x!.date)}. The bank says ${size(x!.amount)}, the books ${size(y!.amount)}.`, todo: "Correct the amount." };
    case "sign": return { title: x!.amount > 0 ? "Money in, entered as money out" : "Money out, entered as money in", who, detail: `${day(x!.date)}, ${size(x!.amount)}.`, todo: "Swap it to the other side." };
    case "late": return { title: "Not at the bank yet", who, detail: c.said ? `Entered ${day(y!.date)}. You said it is real and has not reached the bank.` : c.maybe ? `Entered ${day(y!.date)}, for the same amount as another entry within ten days.` : `Entered ${day(y!.date)}. This is normal for a payment near the end.`, todo: c.maybe ? "Check that it was not entered twice." : "Nothing now. Look for it on the next statement." };
    case "books": return { title: "In the books only", who, detail: `${day(y!.date)}. The bank never had it in this period.`, todo: c.maybe ? "Another entry within ten days has the same amount. If they are one payment, delete one of them." : /\b(cheque|chq)\b/i.test(who) ? "A cheque can take weeks to be paid in. If it was never sent, delete it." : "Find out if it happened. If not, delete it." };
    case "account": return x
      ? { title: "Entered in the wrong account", who: x.description, detail: `${day(x.date)}. The books have it in ${c.other}.`, todo: `Move the entry to this account. If they are two payments, say so under ${c.other}.` }
      : { title: "Belongs in another account", who, detail: `${day(y!.date)}. It is on the statement of ${c.other}.`, todo: `Move the entry to ${c.other}.` };
    case "date": return { title: "Dated in the next period", who, detail: `At the bank ${day(x!.date)}, in the books ${day(y!.date)}.`, todo: "Correct the date. If they are two payments, add the first one." };
    case "opening": if (c.misread) return { title: "They already differ at the start", who: "Opening balance", detail: "A line of the statement was probably misread, and this can be that line.", todo: "Try the CSV from the bank before you change the books." };
      if (c.earlier) return { title: "They already differed at the start", who: "Opening balance", detail: "The mistake is in an earlier month.", todo: `Check ${monthLong(c.earlier)} first.` };
      return { title: "They already differed at the start", who: "Opening balance", detail: "The mistake is older than this statement.", todo: "Add the statement and the entries of the time before." };
    case "gap": return { title: "A statement is missing", who: "Between two statements", detail: c.books.length ? `${plural(c.books.length, "entry", "entries")} in the books cannot be checked.` : c.calm ? `Nothing shows what happened from ${dayLong(c.calm.from)} to ${dayLong(c.calm.to)}.` : "Money moved that no statement shows.", todo: c.calm ? "Add the statement for this time, or say that nothing happened." : "Add the statement for this time." };
    case "unexplained": return { title: "Not explained", who: "Balance in the books", detail: "The entries in the export do not add up to its own balance.", todo: "Check the closing balance, or export the account again." };
  }
}
