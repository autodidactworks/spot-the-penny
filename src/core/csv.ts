import { checkBalances } from "./check";
import { NeedsColumns } from "./columns";
import { accountOf } from "./match";
import { dateAtStart, iso } from "./dates";
import type { Row, Statement } from "./types";

export function splitCsv(text: string, between = ","): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = ""; }
    else if (c === between) { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (c !== "\r") cell += c;
  }
  if (quoted) throw new Error("A quotation mark in this file is opened and never closed, so the payments after it cannot be told apart. Download the file again, or use the PDF.");
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean));
}

/**
 * Files from a computer set to another country write 1.234,50. Those are put the British way. A file with both kinds is
 * refused, because then 1,234 could be either.
 */
export function britishFigures(table: string[][]): string[][] {
  const other = /^[-+−–(£\s]*(?:\d{1,3}(?:[.\s]\d{3})+|\d+),\d{1,2}\s*(?:\)|-|cr|dr)?$/i, british = /^[-+−–(£\s]*(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}\s*(?:\)|-|cr|dr)?$/i, dots = /^[-+−–(£\s]*\d{1,3}(?:\.\d{3})+\s*(?:\)|-|cr|dr)?$/i;
  // Only the columns with money in them, when their headings say so. A reference such as "12,13" is not an amount.
  const money = new Set(table.slice(0, 40).flatMap((r) => (r.filter(Boolean).length > 2 ? r.flatMap((c, i) => (/^[^\d]*\b(amount|balance|debit|credit|value|gross|net|total|vat|tax|fee|paid|money|receipts?|payments?|withdrawals?|deposits?)\b[^\d]*$/i.test(c) && c.length < 40 && r.some((d) => /\bdate\b/i.test(d)) ? [i] : [])) : [])));
  const looks = (re: RegExp) => table.some((r) => r.some((c, i) => (!money.size || money.has(i)) && re.test(c)));
  if (!looks(other)) return table;
  if (looks(british)) throw new Error("Some amounts in this file have a comma before the pence and others a point, so none can be trusted. Export it again with one way of writing amounts.");
  return table.map((r) => r.map((c, i) => ((!money.size || money.has(i)) && (other.test(c) || dots.test(c)) ? c.replace(/(?<=\d)[.\s](?=\d)/g, "").replace(",", ".") : c)));
}

/** Reads a figure however the bank signs it: -12.50, −12.50, (12.50), 12.50- or 12.50 DR. */
const pence = (text: string | undefined): number | null => {
  if (/[€$]/.test(text ?? "")) return null;
  let t = (text ?? "").replace(/[−–]/g, "-").replace(/GBP|[^\dA-Z.,()+-]/gi, "").toUpperCase();
  // A comma that does not split thousands, or a point before three figures, may be the other way of writing: 12,5 or 1.234.
  if (/,(?!\d{2,3}(?!\d))|,\d\d(?!,|\d)|\.\d{3}(?!\d)|\..*,/.test(t)) return null;
  t = t.replace(/,/g, "");
  let sign = 1;
  if (/^\(.+\)$|-$|(?<=\d)(DR|D|OD)$/.test(t)) sign = -1;
  t = t.replace(/^\((.+)\)$/, "$1").replace(/(?<=\d)(-|\+|DR|CR|OD|D|C)$/, "");
  return /^[-+]?\d*\.?\d+$/.test(t) ? sign * Math.round(Number(t) * 100) : null;
};

/** Bank files come as UTF-8 or in the older Windows encoding, where a pound sign is a single byte. */
export function decodeText(bytes: Uint8Array): string {
  // "Unicode text" from Excel: two bytes for each letter, so every other one is nothing.
  const start = bytes.subarray(0, 200), empty = (odd: number) => start.filter((b, i) => i % 2 === odd && b === 0).length > start.length * 0.3;
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || empty(1)) return new TextDecoder("utf-16le").decode(bytes);
  if ((bytes[0] === 0xfe && bytes[1] === 0xff) || empty(0)) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Santander's download is a list of labelled lines, one block for each payment. */
function labelledBlocks(text: string): string[][] | null {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/[\s\u00a0\ufffd]+/g, " ").trim());
  if (!lines.some((l) => /^from: .+ to: /i.test(l)) && !lines.some((l) => /^date: \d/i.test(l))) return null;
  const table = [["Date", "Description", "Amount", "Balance"]];
  let row: string[] | null = null;
  for (const l of lines) {
    const m = /^(date|description|amount|balance): ?(.*)$/i.exec(l);
    if (!m) continue;
    const at = ["date", "description", "amount", "balance"].indexOf(m[1]!.toLowerCase());
    if (at === 0) table.push((row = ["", "", "", ""]));
    if (row) row[at] = m[2]!;
  }
  return table.length > 1 ? table : null;
}

/** Joins the parts of a payee's name, leaving out a part that another one already says. */
const joinNames = (parts: string[]) =>
  parts
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter((p, i, all) => p && !all.some((q, j) => j !== i && q.toLowerCase().includes(p.toLowerCase()) && (q.length > p.length || j < i)))
    .join(" ");

const joinThousands = (r: string[], from: number) => {
  for (let i = from; i < r.length - 1; i++) if (/^[-+−]?£?\d{1,3}$/.test(r[i]!) && /^\d{3}(\.\d{2})?$/.test(r[i + 1]!)) { r.splice(i, 2, r[i]! + r[i + 1]!); i--; }
};

export function parseCsv(text: string, file: string): Statement {
  const clean = text.replace(/^\uFEFF/, "");
  // Rows copied out of a spreadsheet have tabs between them, and some banks use semicolons.
  const top3 = clean.split(/\r?\n/, 3).join("\n"), between = ["\t", ";"].find((c) => top3.split(c).length > 2 && !(c === ";" && top3.split(",").length > top3.split(";").length)) ?? ",";
  const table = labelledBlocks(clean) ?? britishFigures(splitCsv(clean, between));
  // HSBC, for one, exports date, description, amount with no header row.
  const top = table[0];
  if (top && top.length >= 3 && dateAtStart(top[0]!)?.year && pence(top[1]) === null && pence(top[2]) !== null) {
    // Its thousands commas are not quoted, so "-1,200.00" arrives as two cells.
    for (const r of table) joinThousands(r, 2);
    table.unshift(["Date", "Description", "Amount", ...(table.every((r) => r.length > 3 && pence(r[3]) !== null) ? ["Balance"] : [])]);
  }
  const names = (head: string[]) => head.map((h) => h.toLowerCase().replace(/[()]|gbp|£/g, "").trim());
  for (let h = 0; h < Math.min(table.length, 15); h++) {
    const head = names(table[h]!);
    const find = (re: RegExp) => head.findIndex((c) => re.test(c));
    const date = [/^(completed date|date completed)\b/, /^(transaction |posting )?date\b/, /^posted date$/].map(find).find((i) => i >= 0) ?? -1;
    const pounds = find(/^(amount|value)$/), amount = pounds >= 0 ? pounds : find(/^transaction amount$/);
    const out = find(/^(debit|money out|paid out|payments?$)/);
    const into = find(/^(credit|money in|paid in|receipts?$)/);
    const balance = find(/^(account |running |closing )?balance$/);
    const fee = find(/^fee$/), currency = [/^account (currency|ccy)/, /^(payment )?(currency|ccy)( code)?$/, ...(pounds >= 0 && find(/^transaction amount$/) >= 0 ? [] : [/^transaction (currency|ccy)/])].map(find).find((i) => i >= 0) ?? -1, account = find(/^account( number)?$/);
    const state = find(/^(state|status)$/), product = find(/^product$/);
    const kind = find(/^((transaction )?type|debit ?\/ ?credit|credit ?\/ ?debit|dr ?\/ ?cr|cr ?\/ ?dr)$/);
    const labels = [/^name$|counter ?party|^payee/, /^(transaction )?(description|details)$|^memo$|^narrative|merchant/, /^reference$/].flatMap((re) =>
      head.flatMap((c, i) => (re.test(c) ? [i] : [])));
    if (date < 0 || !labels.length || (amount < 0 && (out < 0 || into < 0))) continue;

    const rows: Row[] = [];
    let unread = 0, foreign = 0, stopped = 0, savings = 0;
    // Revolut puts its savings and pockets in the same file. Their rows are the other side of the main account's transfers.
    const main = product >= 0 && table.slice(h + 1).some((r) => r[product] === "Current");
    const accounts = new Set<string>();
    /** The same, with the accounts that have no payments. */
    const seen = new Set<string>();
    /** Lines with a balance and no amount, and the payments read before each. */
    const empty: { before: number; balance: number }[] = [];
    for (const r of table.slice(h + 1)) {
      while (r.length > head.length && !r.at(-1)) r.pop();
      // A comma nobody quoted, in "1,200.00" or in "Smith, Jones & Co", pushes the rest of the line along.
      if (r.length > head.length) joinThousands(r, Math.max(labels[0]!, date) + 1);
      if (r.length > head.length) r.splice(labels[0]!, 1 + r.length - head.length, r.slice(labels[0]!, labels[0]! + 1 + r.length - head.length).join(", "));
      if (state >= 0 && /^(pending|reverted|declined|failed|cancelled|created)$/i.test(r[state] ?? "")) { stopped++; continue; }
      if (main && r[product] !== "Current") { savings++; continue; }
      const d = dateAtStart(r[date] ?? "");
      const figures = amount >= 0 ? [r[amount]] : [r[into], r[out]];
      if (figures.some((f) => /\d/.test(f ?? "") && pence(f) === null) || (d && (figures.some((f) => f && pence(f) === null) || figures.every((f) => f === undefined)))) { unread++; continue; }
      let raw = amount >= 0 ? pence(r[amount]) ?? 0 : (pence(r[into]) ?? 0) - Math.abs(pence(r[out]) ?? 0);
      const cost = Math.abs(fee >= 0 ? pence(r[fee]) ?? 0 : 0);
      const other = currency >= 0 && !!r[currency] && !/^(gbp|£)$/i.test(r[currency]!);
      const digits = /[\d\s*xX-]*\d{4}$/.exec(r[account] ?? "")?.[0].replace(/[\s-]/g, "");
      if (!raw && !cost) {
        if (digits && !other) seen.add(digits);
        const left = d && !other && balance >= 0 ? pence(r[balance]) : null;
        if (left !== null) empty.push({ before: rows.length, balance: left });
        continue;
      }
      if (raw > 0 && amount >= 0 && /^(debit|dr|d)$/i.test(r[kind] ?? "")) raw = -raw;
      if (!d?.year) {
        // Revolut leaves the completed date blank while a payment is still waiting.
        if (r[date] || !/completed/.test(head[date]!)) unread++;
        continue;
      }
      if (other) { foreign++; continue; }
      if (digits) { accounts.add(digits); seen.add(digits); }
      rows.push({
        date: iso(d.year, d.month, d.day),
        description: joinNames(labels.map((i) => r[i] ?? "")),
        amount: raw - cost,
        balance: balance >= 0 ? pence(r[balance]) : null,
      });
    }
    // "Balance brought forward" repeats a balance next to it. Any other balance means money moved and the amount is missing.
    if (seen.size <= 1) for (const e of empty) {
      const near = [rows[e.before - 1], rows[e.before]].flatMap((r) => (r && r.balance !== null ? [r.balance, r.balance - r.amount] : []));
      if (near.length && !near.includes(e.balance)) unread++;
    }
    if (unread) throw new Error(`${unread === 1 ? "One line has a date or an amount" : `${unread} lines have a date or an amount`} that could not be read, so nothing was added. Dates must be day, month, year.`);
    if (!rows.length && foreign) throw new Error("This file is not in pounds. Only pound accounts can be read.");
    if (!rows.length) throw new Error("The columns were recognised, but there are no payments in this file.");

    const notes: string[] = [];
    if (foreign) notes.push(`${foreign} ${foreign === 1 ? "payment in another currency was" : "payments in other currencies were"} left out.`);
    if (stopped) notes.push(`${stopped} ${stopped === 1 ? "payment" : "payments"} marked pending, declined or reverted ${stopped === 1 ? "was" : "were"} left out.`);
    if (savings) notes.push(`${savings} ${savings === 1 ? "line" : "lines"} from savings or pockets ${savings === 1 ? "was" : "were"} left out. Moves to and from them are already on the main account, but any interest is not.`);
    if (accounts.size > 1) notes.push("This file holds more than one account, so its balances cannot be checked. Download each account by itself.");
    // Card files print spending as a plain number. The payment towards the bill gives that away.
    const noBalances = rows.every((r) => r.balance === null);
    if (amount >= 0 && noBalances && rows.some((r) => r.amount < 0 && /payment received|payment.*thank you/i.test(r.description))) {
      for (const r of rows) r.amount = -r.amount;
      notes.push("This looks like a card file that prints spending as a plain number, so spending was counted as money out.");
    }
    else if (amount >= 0 && noBalances && rows.length > 1 && rows.filter((r) => r.amount > 0).length > rows.length * 0.6)
      notes.push("Most payments in this file are money in. If this is a card, press Swap in and out.");
    const drop = (list: Row[]) => list.filter((r, i) => i && r.balance !== null && list[i - 1]!.balance !== null && list[i - 1]!.balance! + r.amount !== r.balance).length;
    if (rows[0]!.date > rows.at(-1)!.date || (rows[0]!.date === rows.at(-1)!.date && drop([...rows].reverse()) < drop(rows))) rows.reverse();
    const opening = rows[0]!.balance === null ? null : rows[0]!.balance - rows[0]!.amount;
    const closing = rows.at(-1)!.balance;
    if (!accounts.size) {
      const above = /^"?account\b.*?([\d\s*xX-]*\d{4})[^\w,]*$/im.exec(clean.split(/\r?\n/, 12).join("\n"));
      if (above) accounts.add(above[1]!.replace(/[\s-]/g, ""));
    }
    return { file, ...accountOf(accounts.size === 1 ? [...accounts][0]! : null), opening, closing, rows, check: checkBalances(rows, opening, closing), notes };
  }
  throw new NeedsColumns("No date, description and amount columns were found in this file.", table);
}
