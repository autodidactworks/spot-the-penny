import { dateAtStart } from "./dates";
import { parseMoney } from "./money";
import type { Page, Word } from "./types";

/** Turns loose words on a page into lines, and works out which column is which. */

export type MoneyColumn = "in" | "out" | "amount" | "balance";
export interface Column { kind: MoneyColumn; x: number; right: number }
export interface Line { y: number; cells: Word[]; text: string }
export interface Table { cols: Column[]; dateRight: number | null }

const PHRASES: [MoneyColumn | "words", RegExp][] = [
  ["out", /paidout|moneyout|withdrawn|withdrawals?|paymentsout|debitamount|debits?|outgoing|out/],
  ["in", /paidin|moneyin|deposits?|deposited|receipts?|paymentsin|creditamount|credits?|incoming|in/],
  ["balance", /(?:account|running|statement|available|yourclosing|closing)?balance/],
  ["amount", /(?:transaction)?amount|value/],
  ["words", /date|description|details|transactions?|type|payee|narrative/],
];
const WHOLE = PHRASES.map(([kind, re]) => [kind, new RegExp(`^(?:${re.source})$`)] as const);
/** Two headings printed so close together that the PDF joins them, such as "Paid In(£) Withdrawn(£)". */
const PAIR = /^(paidin|moneyin|credits?|deposits?|paidout|moneyout|withdrawn|debits?|amount)(paidout|moneyout|withdrawn|debits?|paidin|moneyin|credits?|deposits?|(?:account)?balance)$/;

const bare = (text: string) => text.toLowerCase().replace(/\bgbp\b|[^a-z]/g, "");

export function toLines(page: Page): Line[] {
  const lines: Word[][] = [];
  for (const w of [...page].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const line = lines.at(-1);
    if (line && Math.abs(line[0]!.y - w.y) <= 2.5) line.push(w);
    else lines.push([w]);
  }
  const made = lines.map((words) => {
    const cells: Word[] = [];
    for (const w of words.sort((a, b) => a.x - b.x)) {
      const prev = cells.at(-1);
      // Words of one phrase sit close together; columns are further apart.
      if (prev && w.x - prev.right < 5 && !(parseMoney(prev.text) && parseMoney(w.text))) {
        prev.text += (w.x - prev.right > 0.8 ? " " : "") + w.text;
        prev.right = w.right;
      } else if (prev && /^(CR|DR|OD)$/.test(w.text) && w.x - prev.right < 12 && parseMoney(prev.text)) prev.text += ` ${w.text}`;
      else cells.push({ ...w });
    }
    return { y: words[0]!.y, cells };
  });
  // A figure can sit a hair above or below the rest of its line.
  const joined: { y: number; cells: Word[] }[] = [];
  const onlyMoney = (l: { cells: Word[] }) => l.cells.every((c) => parseMoney(c.text));
  for (const line of made) {
    const prev = joined.at(-1);
    const apart = prev && line.cells.every((a) => prev.cells.every((b) => a.right < b.x || b.right < a.x));
    if (prev && apart && line.y - prev.y <= 6 && onlyMoney(line) !== onlyMoney(prev)) {
      if (onlyMoney(prev)) prev.y = line.y;
      prev.cells = [...prev.cells, ...line.cells].sort((a, b) => a.x - b.x);
    } else joined.push(line);
  }
  return joined.map((l) => ({ ...l, text: l.cells.map((c) => c.text).join(" ") }));
}

function columnsIn(cells: Word[]): Column[] {
  return cells.flatMap((c): Column[] => {
    const t = bare(c.text);
    const kind = WHOLE.find(([, re]) => re.test(t))?.[0];
    if (kind) return kind === "words" ? [] : [{ kind, x: c.x, right: c.right }];
    const pair = PAIR.exec(t);
    if (!pair) return [];
    const middle = c.x + ((c.right - c.x) * pair[1]!.length) / t.length;
    return [...columnsIn([{ ...c, text: pair[1]!, right: middle }]), ...columnsIn([{ ...c, text: pair[2]!, x: middle }])];
  });
}

/** Joins a heading split over two printed lines, such as "Money" above "out". */
function stacked(top: Line, bottom: Line): Word[] {
  const used = new Set<Word>();
  const cells = top.cells.map((a) => {
    const under = bottom.cells.find((b) => !used.has(b) && b.x < a.right && b.right > a.x);
    if (!under) return a;
    used.add(under);
    return { ...a, text: `${a.text} ${under.text}`, x: Math.min(a.x, under.x), right: Math.max(a.right, under.right) };
  });
  return [...cells, ...bottom.cells.filter((b) => !used.has(b))].sort((a, b) => a.x - b.x);
}

const usable = (cols: Column[]) => {
  const has = (k: MoneyColumn) => cols.some((c) => c.kind === k);
  return (has("in") && has("out")) || has("amount");
};

/** Reads the line at `i` as a table heading, with help from its neighbours when a heading wraps. */
export function findHeader(lines: Line[], i: number): Table | null {
  const line = lines[i]!;
  if (dateAtStart(line.text)) return null;
  if (!line.cells.some((c) => /\b(date|description|details|transactions?|type|payee|narrative)\b/i.test(c.text))) return null;
  const near = [lines[i + 1], lines[i - 1]].filter(
    (l): l is Line => !!l && Math.abs(l.y - line.y) <= 14 && !l.cells.some((c) => parseMoney(c.text) || dateAtStart(c.text)),
  );
  const options = [line.cells, ...near.map((l) => (l.y > line.y ? stacked(line, l) : stacked(l, line)))];
  let best: Column[] = [];
  for (const cells of options) {
    const cols = columnsIn(cells);
    if (usable(cols) && cols.length > best.length) best = cols;
  }
  const end = Math.max(...best.map((c) => c.right));
  // Figures under the headings make this a payment, not a heading. Figures in a side panel do not.
  if (!best.length || line.cells.some((c) => c.x < end && parseMoney(c.text))) return null;
  const date = line.cells.find((c) => /\bdate\b/i.test(c.text));
  // "Date Description" can print as one phrase, which says nothing about where dates end.
  return { cols: best, dateRight: date && /date$/i.test(date.text) ? date.right : null };
}

/** The column a figure belongs to, or null when it is not under any of them. */
export function columnOf(cell: Word, cols: Column[]): MoneyColumn | null {
  const gap = (c: Column) => Math.min(Math.abs(c.right - cell.right), Math.abs(c.x - cell.x), Math.abs((c.x + c.right - cell.x - cell.right) / 2));
  const best = cols.reduce((a, b) => (gap(b) < gap(a) ? b : a));
  return gap(best) <= 40 ? best.kind : null;
}
