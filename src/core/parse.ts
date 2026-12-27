import { accountOf } from "./match";
import { checkBalances } from "./check";
import { dateAtStart, resolveYear, statementDates } from "./dates";
import { columnOf, findHeader, toLines, type Line, type MoneyColumn, type Table } from "./layout";
import { parseMoney, pounds, signed, type Money } from "./money";
import type { Page, Row, Statement, Word } from "./types";

export { toLines };

/** Matches a phrase even when the PDF has put stray spaces inside its words. */
const loose = (...phrases: string[]) => phrases.map((p) => [...p.replace(/ /g, "")].join("\\s*")).join("|");
const OPENING = loose("balance brought", "balance b/f", "balance bf", "brought forward", "opening balance", "starting balance", "start balance",
  "previous statement balance", "previous balance", "balance on last statement", "balance from last statement", "balance from previous statement");
const CLOSING = loose("balance carried", "balance c/f", "balance cf", "carried forward", "closing balance", "ending balance", "end balance", "new balance");
const FINAL = loose("closing balance", "ending balance", "your new balance");
/** A balance label printed as a row of its own. What may follow it is limited, so a shop called New Balance stays a payment. */
const balanceRow = (labels: string) =>
  new RegExp(`^(?:your\\s+|total\\s+)?(?:${labels})(?:\\s*${loose("forward")})?(?=$|[\\s:.]*(?:$|\\d|on\\b|at\\b|as\\b|from\\b|to\\b))`, "i");
const SUMMARY = loose("closing balance", "ending balance", "end balance", "new balance");
const FINAL_ROW = new RegExp(`^(?:your\\s*)?(?:${SUMMARY})`, "i");
const OPENING_ROW = balanceRow(OPENING), CLOSING_ROW = balanceRow(CLOSING);
const STATEMENT_TOTAL = /^(statement|page|grand|sub)[\s-]*totals?\b/i;
const TOTAL_ROW = /^(sub)?totals?$|^total\s+(debits?|credits?|money|paid|payments?|deposits?|withdrawals?|withdrawn|in|out|fees|charges|interest|spend|spent|new|for|of|card|transactions?|purchases?|amount)\b/i;
/** Payment-type codes that start a new payment on layouts that print the date once a day. */
const TYPE_CODE = /^(VIS|DD|SO|BP|CR|DR|ATM|TFR|OBP|CHQ|POS|DEB|FPI|FPO|BGC|DPC|\)\)\))(?=\s|$)/;
const ANY_MONEY = /[-+–−(]?\s?£?\s?-?\d[\d,]*\.\s?\d\s?\d\)?(?:\s?(?:CR|DR|OD|D)\b|[-+](?!\d))?/gi;

/** Finds a labelled balance outside the table, such as "Closing Balance £120.00" in a summary box. */
function labelled(lines: Line[], labels: string): Money | null {
  const label = new RegExp(labels, "i");
  for (const [i, line] of lines.entries()) {
    for (const [n, cell] of line.cells.entries()) {
      const at = label.exec(cell.text);
      // "NEW BALANCE YORK" is a shop. A label is followed by its figure, its date or nothing.
      if (!at || !/^\s*(?:[^\sa-z]|$|(?:on|at|as|to|from|gbp|forward|closing|new|carried)\b)/i.test(cell.text.slice(at.index + at[0].length))) continue;
      const after = [cell.text.slice(at.index + at[0].length), ...line.cells.slice(n + 1).map((c) => c.text)].join(" ");
      const found = after.match(ANY_MONEY)?.[0];
      if (found && after.indexOf(found) <= 45) return parseMoney(found);
      // Some summaries print the figure underneath its label.
      const below = lines[i + 1];
      if (found || !below || below.y - line.y < 0 || below.y - line.y > 25) continue;
      const under = below.cells.find((c) => parseMoney(c.text) && c.x < cell.right + 4 && c.right > cell.x - 4);
      if (under) return parseMoney(under.text);
      const run = below.text.match(ANY_MONEY) ?? [];
      if (run.length > 1 && line.cells.length === 1) {
        // "Previous balance ... Closing balance" printed as one phrase above one run of figures.
        if (at.index === 0) return parseMoney(run[0]!.replace(/^[-+]/, ""));
        if (at.index + at[0].length === cell.text.length) return parseMoney(run.at(-1)!);
      }
    }
  }
  return null;
}

/** HSBC and NatWest print the account number under its heading. */
function accountBelow(lines: Line[]): RegExpExecArray | null {
  const at = lines.findIndex((l) => /account\s*n(o|um)/i.test(l.text));
  const cell = lines.slice(at + 1, at + 3).flatMap((l) => (at < 0 ? [] : l.cells)).find((c) => /^\d{8}$/.test(c.text));
  return cell ? /^(\d{4})(\d{4})$/.exec(cell.text) : null;
}

/** Lloyds-style summaries say "Balance on 1 May 2026 £10.00" twice: the first and last day. */
function datedBalances(lines: Line[]): { first: Money; last: Money } | null {
  const found: { date: string; money: Money }[] = [];
  for (const { text } of lines) {
    for (const m of text.matchAll(/\bbalance (?:on|at|as at)\s+/gi)) {
      const rest = text.slice(m.index + m[0].length);
      const d = dateAtStart(rest);
      const money = d?.year ? parseMoney(rest.slice(d.length).match(ANY_MONEY)?.[0] ?? "") : null;
      if (d?.year && money) found.push({ date: resolveYear(d, [])!, money });
    }
  }
  found.sort((a, b) => (a.date < b.date ? -1 : 1));
  return found.length >= 2 && found[0]!.date !== found.at(-1)!.date ? { first: found[0]!.money, last: found.at(-1)!.money } : null;
}

/** The bank's own totals of money in and out, when the summary prints both. */
function printedTotals(lines: Line[]): { in: number; out: number } | null {
  const find = (label: RegExp) => {
    for (const [i, line] of lines.entries()) {
      for (const [n, cell] of line.cells.entries()) {
        const at = label.exec(cell.text);
        if (!at) continue;
        const beside = parseMoney(cell.text.slice(at[0].length)) ?? parseMoney(line.cells[n + 1]?.text ?? "");
        if (beside) return beside.pence;
        // Revolut prints one row of headings with the figures underneath.
        const below = new RegExp(OPENING, "i").test(line.text) && lines[i + 1];
        const under = below && below.cells.find((c) => parseMoney(c.text) && c.x < cell.right + 4 && c.right > cell.x - 4);
        if (under) return parseMoney(under.text)!.pence;
      }
    }
    return null;
  };
  /** Monzo prints a signed figure and puts its label after it or underneath. */
  const over = (label: string, sign: "in" | "out") => {
    for (const [i, line] of lines.entries()) {
      const same = new RegExp(`([-+–−]£[\\d,]+\\.\\d\\d)\\s+${label}$`, "i").exec(line.text);
      if (same) return parseMoney(same[1]!)!.pence;
      const cell = line.cells.find((c) => new RegExp(`^${label}$`, "i").test(c.text));
      const above = cell && lines.slice(Math.max(0, i - 2), i).filter((l) => line.y - l.y <= 25).flatMap((l) => l.cells)
        .findLast((c) => c.x < cell.right + 4 && c.right > cell.x - 4 && parseMoney(c.text)?.sign === sign);
      if (above) return parseMoney(above.text)!.pence;
    }
    return null;
  };
  const deposits = over("total deposits", "in"), outgoings = over("total outgoings", "out");
  if (deposits !== null && outgoings !== null) return { in: deposits, out: outgoings };
  const into = find(/^(total )?((payments?|paid|money) in|credits|deposits)[\s:.]*/i), out = find(/^(total )?((payments?|paid|money) out|withdrawn|debits|withdrawals)[\s:.]*/i);
  return into === null || out === null ? null : { in: into, out };
}

interface Draft { y: number; page: number; list: number; date: string; dated: boolean; words: string; before: string[]; after: string[]; money: Money; column: MoneyColumn; balance: Money | null }
/** Words in the table with no amount beside them. They belong to the payment above or below. */
interface Loose { y: number; page: number; words: string; dated: boolean; next: number }

function readTable(pageLines: Line[][], known: string[]) {
  let inferred = false;
  let table: Table | null = null, hasBalance = false;
  let opening: Money | null = null, closing: Money | null = null, last: Money | null = null;
  let postedDates = false, finished = false;
  let wordsX: number | null = null, list = 0;
  let date: string | null = null, dateX: number | null = null;
  const edges = new Map<MoneyColumn, { x: number; right: number }>();
  let drafts: Draft[] = [], notes: Loose[] = [];
  const unread = new Map<number, number>(), leftOut = new Set<number>();

  pageLines.forEach((lines, page) => {
    /** A dated line with a figure on it that ended up outside the list. */
    const missed = (line: Line) => {
      if (dateAtStart(line.cells[0]!.text) && line.cells.slice(1).some((c) => parseMoney(c.text))) unread.set(page, (unread.get(page) ?? 0) + 1);
    };
    let inTable = false, skipping = false, lastY = 0;
    lines.forEach((line, i) => {
      const header = findHeader(lines, i);
      if (header) {
        const balance = header.cols.some((c) => c.kind === "balance");
        // A second list with no balance beside it holds payments that are pending or were reversed.
        skipping = hasBalance && !balance;
        if (skipping) return;
        if (balance && !hasBalance) { for (const d of drafts) leftOut.add(d.page + 1); drafts = []; notes = []; opening = closing = last = null; date = null; }
        hasBalance = balance;
        list++;
        table = header;
        dateX = null;
        edges.clear();
        inTable = true;
        lastY = line.y;
        return;
      }
      if (skipping) {
        if (dateAtStart(line.cells[0]!.text) && line.cells.some((c) => parseMoney(c.text))) leftOut.add(page + 1);
        return;
      }
      if (!table) return missed(line);
      const { cols, dateRight } = table;
      const first = line.cells[0]!;
      const atDate = dateX !== null ? Math.abs(first.x - dateX) <= 6 : dateRight === null || first.x <= dateRight + 5;
      const found = atDate ? dateAtStart(first.text) ?? dateAtStart(line.text) : null;

      const edge = Math.min(...cols.map((c) => c.x)) - 45, end = Math.max(...cols.map((c) => c.right)) + 10;
      const placed = new Map<Word, { kind: MoneyColumn; money: Money; x: number; right: number }>();
      for (const c of line.cells) {
        const money = c.right > edge && c.x < end ? parseMoney(c.text) : null;
        const kind = money && columnOf(c, cols);
        if (money && kind) placed.set(c, { kind, money, x: c.x, right: c.right });
      }
      const figures = [...placed.values()];

      const fits = (l: Line | undefined) => !!l && l.cells.some((c) => parseMoney(c.text) && (edges.size ? [...edges.values()].some((e) => Math.abs(e.right - c.right) <= 3 || Math.abs(e.x - c.x) <= 1) : !!columnOf(c, cols)));
      const wraps = () => [1, 2].some((n) => fits(lines[i + n]) && lines[i + n]!.y - line.y < 30);
      if (!inTable || line.y - lastY > 60) {
        // The list goes on after a gap or a page break when a dated line has its figures in the same places.
        // Without a date it must be a new page of an unfinished list, so a summary under the list is not read as payments.
        const goesOn = !finished && drafts.length > 0 && drafts.at(-1)!.page < page && dateX !== null && first.x > dateX + 8;
        inTable = (!!found && dateX !== null && (fits(line) || (!finished && wraps()))) || (goesOn && (fits(line) || ((TYPE_CODE.test(line.text) || (!!wordsX && Math.abs(first.x - wordsX) <= 2)) && wraps())));
        if (!inTable) return missed(line);
      }
      if (found && dateX === null) dateX = first.x;

      let words = line.cells.filter((c) => !placed.has(c) && c.x < end && c.x >= (dateX ?? first.x) - 6).map((c) => c.text).join(" ").trim();
      if (found) {
        const day = resolveYear(found, known);
        if (!day) throw new Error("The payments have no year on them and the statement period could not be found.");
        date = day;
        if (!found.year) inferred = true;
        words = words.slice(found.length).trim();
        // Some layouts print a second "posted" date next to the first.
        const second = dateAtStart(words);
        if (second && (second.year || dateAtStart(line.cells[1]?.text ?? ""))) {
          words = words.slice(second.length).trim();
          postedDates = true;
        }
      } else if (postedDates) words = words.slice(dateAtStart(words)?.length ?? 0).trim();

      const value = figures.find((f) => f.kind !== "balance" && f.money.pence) ?? figures.find((f) => f.kind !== "balance");
      const balance = figures.findLast((f) => f.kind === "balance");
      if (OPENING_ROW.test(words) || CLOSING_ROW.test(words)) {
        const money = (balance ?? value)?.money ?? parseMoney(words.match(ANY_MONEY)?.at(-1) ?? "");
        // On later pages "brought forward" repeats the previous page's balance.
        if (money && OPENING_ROW.test(words)) { if (!drafts.length) opening ??= money; else last ??= money; }
        else if (money) {
          closing = money;
          inTable = false;
          finished = FINAL_ROW.test(words);
        }
        lastY = line.y;
        return;
      }
      if (STATEMENT_TOTAL.test(words) || (TOTAL_ROW.test(words) && !found)) return;

      if (!value || !date) {
        if (value && !date) unread.set(page, 2);
        if (!words) return;
        const above = drafts.at(-1);
        if (/^(CR|DR)$/.test(words) && above?.page === page && line.y - above.y < 14) {
          above.money = { ...above.money, sign: words === "CR" ? "in" : "out", lettered: true };
          return;
        }
        const indented = found || (dateX !== null ? first.x > dateX + 8 : true);
        if (indented && (line.y - lastY < 26 || wraps())) {
          notes.push({ y: line.y, page, words, dated: !!found || TYPE_CODE.test(words), next: drafts.length });
          lastY = line.y;
        }
        return;
      }
      closing = null; // A balance carried forward before this payment was only the end of a page.
      for (const f of figures) edges.set(f.kind, f);
      if (found && line.cells[1] && !placed.has(line.cells[1])) wordsX = line.cells[1].x;
      drafts.push({ y: line.y, page, list, date, dated: !!found, words, before: [], after: [], money: value.money, column: value.kind, balance: balance?.money ?? null });
      lastY = line.y;
    });
  });
  return { found: !!table, opening, closing, last, drafts, notes, inferred, leftOut: [...leftOut], unread: [...unread].filter(([page, n]) => n > 1 || page > (drafts.at(-1)?.page ?? 0)).map(([page]) => page + 1) };
}

/** Joins loose lines to payments. Banks differ: the figures can sit on the first, middle or last line of a payment. */
function attach(drafts: Draft[], notes: Loose[]) {
  let above = 0, below = 0;
  for (const n of notes) {
    const next = drafts[n.next];
    if (n.dated && next?.page === n.page && !next.dated) above++;
    // The next payment starts on its own dated line, so this one can only belong to the payment before.
    else if (!n.dated && (!next || next.page !== n.page || next.dated)) below++;
  }
  const figuresLast = above > below;
  // Where the space between two payments is clearly wider than the space inside them, it shows which lines go together.
  const placed = new Set<Loose>();
  for (const at of new Set(notes.map((n) => n.next))) {
    const run = notes.filter((n) => n.next === at), prev = drafts[at - 1], next = drafts[at];
    if (!prev || !next || run.some((n) => n.dated) || [prev, ...run].some((n) => n.page !== next.page)) continue;
    const ys = [prev.y, ...run.map((n) => n.y), next.y], gaps = ys.slice(1).map((y, i) => y - ys[i]!);
    const widest = gaps.indexOf(Math.max(...gaps));
    if (gaps.some((g, i) => i !== widest && gaps[widest]! < g * 1.35)) continue;
    run.forEach((n, i) => { (i < widest ? prev.after : next.before).push(n.words); placed.add(n); });
  }
  for (const n of notes) {
    if (placed.has(n)) continue;
    const prev = drafts[n.next - 1], next = drafts[n.next];
    const up = prev?.page === n.page ? n.y - prev.y : Infinity, down = next?.page === n.page ? next.y - n.y : Infinity;
    const centred = (next && !next.words && down <= up) || (prev && !prev.words && up < down && up < 14);
    if (n.dated && next?.dated) continue;
    // Nothing above it in this list, so a line this close can only belong to the payment below.
    if (up === Infinity && down <= 28) { next!.before.push(n.words); continue; }
    const mode = n.dated ? true : next?.page === n.page && next.dated ? false : figuresLast;
    if (centred ? down <= up : mode) { if (down < 80) next!.before.push(n.words); }
    else if (up < 80) prev!.after.push(n.words);
  }
}

/** Monzo prints a statement for each pot after the account's own. Its rows are the other side of the account's "Transfer to Pot" rows. */
const isPot = (lines: Line[]) => lines.some((l) => l.cells.some((c) => /^pot statement\b/i.test(c.text))) && lines.some((l) => /\bpot balance\b/i.test(l.text));

/** Puts payments in date order when a file holds one list after another, each printed newest first. Revolut does this for each part of a period. */
function oldestFirst(drafts: Draft[]): Draft[] {
  const parts: Draft[][] = [];
  for (const d of drafts) {
    const prev = parts.at(-1)?.at(-1);
    if (prev && d.date <= prev.date) parts.at(-1)!.push(d);
    else if (prev && d.list === prev.list) return drafts[0]!.date > drafts.at(-1)!.date ? [...drafts].reverse() : drafts;
    else parts.push([d]);
  }
  if (parts.every((p) => p[0]!.date === p.at(-1)!.date)) return drafts;
  parts.sort((a, b) => (a.at(-1)!.date < b.at(-1)!.date ? -1 : 1));
  // Lists over the same days are different accounts, not one list in parts.
  if (parts.some((p, i) => i > 0 && p.at(-1)!.date < parts[i - 1]![0]!.date)) return [...drafts].reverse();
  return parts.flatMap((p) => p.reverse());
}

export function parseStatement(pages: Page[], file: string): Statement {
  const everyPage = pages.map(toLines);
  const pot = everyPage.findIndex((lines, i) => i > 0 && isPot(lines));
  const pageLines = pot < 0 ? everyPage : everyPage.slice(0, pot);
  const all = pageLines.flat();
  const period = statementDates(all.map((l) => l.cells.map((c) => c.text).join(" | ")).concat(all.map((l) => l.text)));
  const t = readTable(pageLines, period.dates);
  let drafts = t.drafts;

  const empty = "This statement has no payments on it, so there is nothing to add.";
  if (!drafts.length && /\b(?:there (?:were|are)|you have|you had) no (?:transactions|payments)\b/i.test(all.map((l) => l.text).join("\n"))) throw new Error(empty);
  const totals = printedTotals(all);
  if (!drafts.length && totals && !totals.in && !totals.out) throw new Error(empty);
  if (!t.found) throw new Error("No payments table was found. This bank's layout is not supported yet; try the CSV download from your bank.");
  if (!drafts.length && t.opening && t.closing && signed(t.opening) === signed(t.closing)) throw new Error(empty);
  if (!drafts.length && /[€$]\s?\d|\d\s(EUR|USD)\b/.test(all.map((l) => l.text).join("\n")))
    throw new Error("This statement is not in pounds. Only pound accounts can be read.");
  if (!drafts.length) throw new Error("A payments table was found, but no payments could be read from it.");
  attach(drafts, t.notes);

  const newestFirst = drafts[0]!.date > drafts.at(-1)!.date;
  // A card check for £0.00 moves no money. The CSV reader leaves these out too.
  drafts = oldestFirst(drafts).filter((d) => d.money.pence);
  if (!drafts.length) throw new Error(empty);
  const dated = datedBalances(all);
  const opening = t.opening ?? (newestFirst ? t.last : null) ?? labelled(all, OPENING) ?? dated?.first ?? null;
  // A summary that names the closing balance outranks a "carried forward" line, which may only be the end of a page.
  const closing = labelled(all, FINAL) ?? t.closing ?? labelled(all, SUMMARY) ?? dated?.last ?? null;

  const text = all.map((l) => l.text).join("\n");
  let card = false;
  if (drafts.every((d) => !d.balance)) {
    // The payment towards the bill shows which way the figures run. Failing that, words only a card statement uses.
    const paid = drafts.find((d) => d.column === "amount" && /payment received|payment.*thank ?you/i.test(d.words));
    card = paid ? paid.money.sign !== null && !(paid.money.lettered && paid.money.sign === "out") && (paid.money.sign === "out" || drafts.some((d) => !d.money.sign))
      : /credit limit|minimum payment|your new balance|credit card|partnership card|barclaycard|american express/i.test(text) && !/sort ?code/i.test(text);
  }
  const options = [build(drafts, opening, closing, card)];
  // The bank's own totals settle what the wording leaves open: whether plain amounts are spending, and which way a one-day list runs.
  if (drafts.every((d) => d.column === "amount" && !d.balance)) options.push(build(drafts, opening, closing, !card));
  if (drafts[0]!.date === drafts.at(-1)!.date) options.push(build([...drafts].reverse(), opening, closing, card));
  // A file in parts prints an opening and a closing balance for each. The payments' own balances show which ones are the ends.
  const openings = pageLines.map((l) => labelled(l, OPENING)).filter((m) => m !== null);
  const parts = new Set(openings.map(signed)).size;
  if (parts > 1 && drafts.every((d) => d.balance))
    for (const o of openings) for (const c of pageLines.map((l) => labelled(l, FINAL))) if (c) options.push(build(drafts, o, c, card));
  const best = options.find((o) => o.check.status === "matched") ?? options[0]!;

  const added = { in: 0, out: 0 };
  for (const r of best.rows) added[r.amount > 0 ? "in" : "out"] += Math.abs(r.amount);
  // Agreeing with the bank's own totals proves the first and last payments too.
  const each = pageLines.map(printedTotals).filter((x) => x !== null);
  const sum = { in: each.reduce((n, x) => n + x.in, 0), out: each.reduce((n, x) => n + x.out, 0) };
  const proven = !!totals && [totals, sum].some((x) => x.in === added.in && x.out === added.out);
  const notes = proven ? [] : best.notes;
  // No printed balance proves the first or last payment, and the bank's own totals say something is missing.
  const short = !!totals && !proven && best.check.status === "matched" && best.notes.length > 0;
  if (t.inferred && period.unsure) notes.push(`The payments have no year on them, so ${best.rows.at(-1)!.date.slice(0, 4)} was worked out from the page. Check it.`);
  if (totals && !proven && best.check.status === "matched")
    notes.push(`The statement prints ${pounds(totals.in)} in and ${pounds(totals.out)} out, but the payments read here come to ${pounds(added.in)} in and ${pounds(added.out)} out.`);
  if (t.leftOut.length && !proven)
    notes.push(`Page ${t.leftOut.join(" and ")} has a list with no balances beside it, such as pending or reversed payments. It was left out.`);
  if (parts > 1 && best.check.status === "mismatch")
    notes.push("This file prints more than one opening balance, so it may hold more than one account. Download each account by itself.");
  if (pot > 0) notes.push(`Page ${pot + 1}${pot + 1 < pages.length ? " onwards is" : " is"} about pots and was left out. Moves to and from a pot are already on the account. Anything paid straight from a pot is only shown there.`);
  if (t.unread.length)
    notes.push(`Page ${t.unread.join(" and ")} has lines that look like payments but could not be read. Compare it with the list here.`);
  if (period.isPeriod) {
    const day = 86400000, from = Date.parse(period.dates[0]!) - 35 * day, to = Date.parse(period.dates[1]!) + 35 * day;
    if (best.rows.some((r) => Date.parse(r.date) < from || Date.parse(r.date) > to))
      notes.push("Some payments are dated well outside the statement's own period. Check the dates.");
  }
  const [starts, ends] = period.dates, covers = period.isPeriod && !!starts && !!ends && best.rows.every((r) => r.date >= starts && r.date <= ends);
  const turns = best.rows.filter((r, i, all) => i > 0 && r.date < all[i - 1]!.date);
  if (!card && turns.length) notes.push(`The dates do not run in order around ${turns[0]!.date.split("-").reverse().join("/")}. Check them against the statement.`);
  const digits = /(?:account|a\/c)\s*(?:number|no\.?|num)?\s*:?\s*(?:\d\d-\d\d-\d\d\s+)?(\d{4})\s?(\d{4})\b(?! ?\d)/i.exec(text) ?? accountBelow(all);
  return { file, ...accountOf(digits && digits[1]! + digits[2]!), ...best, ...(covers ? { period: [starts, ends] as [string, string] } : {}), check: short ? { status: "unchecked", breaks: [] } : best.check, notes, ...(t.unread.length || short ? { incomplete: true } : {}) };
}

function build(drafts: Draft[], open: Money | null, close: Money | null, card: boolean) {
  // A card statement prints what you owe as a plain number, and CR or a minus when it owes you.
  const owed = (m: Money) => (m.sign === null || (m.sign === "out" && m.lettered) ? -m.pence : m.pence);
  const read = (m: Money | null) => m && (card ? owed(m) : signed(m));
  let opening = read(open), closing = read(close);
  const notes: string[] = [], missing: ("opening" | "closing")[] = [];

  // Once a minus or CR shows up anywhere, the bank signs its amounts and a plain one means the other direction.
  const signs = drafts.some((d) => d.money.sign);
  let running = opening, guessed = false;
  const rows: Row[] = drafts.map((d) => {
    const balance = read(d.balance);
    let amount: number;
    if (d.column === "in") amount = d.money.sign === "out" ? -d.money.pence : d.money.pence;
    else if (d.column === "out") amount = d.money.sign === "in" ? d.money.pence : -d.money.pence;
    else if (card) amount = owed(d.money);
    else if (d.money.sign) amount = signed(d.money);
    else {
      // No sign printed: let the bank's own balance say which way the money went.
      const down = running !== null && balance !== null && running - d.money.pence === balance;
      if (running === null && !signs) guessed = true;
      amount = down ? -d.money.pence : d.money.pence;
    }
    running = balance ?? (running === null ? null : running + amount);
    return { date: d.date, description: [...d.before, d.words, ...d.after].join(" ").replace(/\s+/g, " ").trim(), amount, balance };
  });

  // Lloyds-group summaries can give the balance after the first payments, not before.
  const firstDay = rows.findLast((r) => r.date === rows[0]!.date && r.balance !== null);
  if (opening !== null && rows[0]!.balance !== null && opening + rows[0]!.amount !== rows[0]!.balance && (firstDay?.balance === opening || rows[0]!.balance === opening)) opening = null;
  const check = checkBalances(rows, opening, closing);
  if (opening === null) {
    if (rows[0]!.balance !== null) opening = rows[0]!.balance - rows[0]!.amount;
    if (guessed) check.status = check.status === "matched" ? "unchecked" : check.status;
    if (check.status === "matched") missing.push("opening");
  }
  if (closing === null) {
    closing = rows.at(-1)!.balance;
    if (closing !== null && check.status === "matched") missing.push("closing");
  }
  const ends = { opening: "first payment", closing: "last payment" };
  if (missing.length) notes.push(`This statement prints no ${missing.join(" or ")} balance, so compare the ${missing.map((m) => ends[m]).join(" and the ")} with it.`);
  return { opening, closing, rows, check, notes };
}
