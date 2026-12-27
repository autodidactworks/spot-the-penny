import { describe, expect, test } from "vitest";
import { joinStatements } from "../src/core/bank";
import { checkBalances } from "../src/core/check";
import type { Ledger } from "../src/core/ledger";
import { findMoves, isSlip, reconcile, withMoves, type Kind, type Result, type Settings } from "../src/core/reconcile";
import { sampleAccount } from "../src/core/sample";
import type { Row, Statement } from "../src/core/types";

type Line = [day: number | string, description: string, amount: number];
const date = (d: number | string) => (typeof d === "string" ? d : `2026-11-${String(d).padStart(2, "0")}`);
const rowsOf = (lines: Line[]): Row[] => lines.map(([d, description, amount]) => ({ date: date(d), description, amount, balance: null }));
const total = (rows: Row[]) => rows.reduce((n, r) => n + r.amount, 0);
const statement = (lines: Line[], opening = 100000, file = "nov.pdf"): Statement => {
  let run = opening;
  const rows = rowsOf(lines).map((r) => ({ ...r, balance: (run += r.amount) }));
  return { file, account: "ending 5678", opening, closing: run, rows, check: checkBalances(rows, opening, run) };
};
const ledger = (lines: Line[], opening = 100000): Ledger => { const rows = rowsOf(lines); return { file: "books.csv", account: null, opening, closing: opening + total(rows), rows, notes: [] }; };
const run = (bank: Line[], books: Line[], settings?: Settings, opening?: number) => reconcile(joinStatements([statement(bank)]), ledger(books, opening), settings);
const acrossAccounts = (list: { name: string; result: Result }[]) => { const moves = findMoves(list.map((x) => x.result)); return list.map((x, i) => withMoves(x.result, moves, i, list.map((y) => y.name))); };
const found = (r: Result) => r.causes.map((c) => [c.kind, c.effect]);
/** The sum everything rests on. */
const holds = (r: Result) => expect(r.booksClosing! + r.causes.reduce((n, c) => n + c.effect, 0)).toBe(r.bankClosing);

const START: Line = [1, "OAK LTD", 50000], END: Line = [29, "RENT", -30000];

describe("the sample", () => {
  test("four causes make up £412.60", () => {
    const { statements, ledger: books } = sampleAccount(), r = reconcile(joinStatements(statements), books);
    expect(statements[0]!.check.status).toBe("matched");
    expect(r.difference).toBe(41260);
    expect(found(r)).toEqual([["missing", -18640], ["missing", 9280], ["twice", -31000], ["amount", -900]]);
    expect([r.booksClosing, r.bankClosing]).toEqual([862696, 821436]);
    holds(r);
  });
});

describe("one mistake at a time", () => {
  const cases: [string, Line[], Line[], [Kind, number][]][] = [
    ["missing from the books", [START, [9, "SHELL LEEDS", -4000], END], [START, END], [["missing", -4000]]],
    ["entered twice", [START, [9, "SHELL LEEDS", -4000], END], [START, [9, "Shell", -4000], [10, "Shell", -4000], END], [["twice", 4000]]],
    ["a transfer entered from both accounts", [START, [9, "TO SAVINGS", -4000], END], [START, [9, "Transfer to savings", -4000], [9, "Transfer to savings", -4000], END], [["transfer", 4000]]],
    ["digits swapped", [START, [9, "SHELL LEEDS", -5490], END], [START, [9, "Shell", -4590], END], [["amount", -900]]],
    ["the point in the wrong place", [START, [9, "SHELL LEEDS", -5490], END], [START, [9, "Shell", -54900], END], [["amount", 49410]]],
    ["money in entered as money out", [START, [9, "ELM LTD REFUND", 2500], END], [START, [9, "Elm Ltd", -2500], END], [["sign", 5000]]],
    ["not at the bank yet", [START, END], [START, [28, "Cheque 102 Pine", -7000], END], [["late", 7000]]],
    ["never at the bank", [START, END], [START, [8, "Pine", -7000], END], [["books", 7000]]],
    ["dated after the month", [START, [30, "PINE LTD", -7000]], [START, ["2026-12-02", "Pine Ltd", -7000]], [["date", -7000]]],
  ];
  test.each(cases)("%s", (_, bank, books, want) => {
    const r = run(bank, books);
    expect(found(r)).toEqual(want);
    expect(r.proven).toBe(want.every(([k]) => k === "late"));
    holds(r);
  });
});

describe("what is right is left alone", () => {
  test("the same books are proven", () => { const r = run([START, END], [START, END]); expect(r.proven).toBe(true); expect(r.difference).toBe(0); });
  test("equal payments each need their own", () => {
    const fares: Line[] = [[4, "TFL", -280], [5, "TFL", -280], [6, "TFL", -280], [11, "TFL", -280]];
    expect(run([START, ...fares, END], [START, ...fares, END]).proven).toBe(true);
    expect(found(run([START, ...fares, END], [START, ...fares.slice(1), END]))).toEqual([["missing", -280]]);
    expect(found(run([START, ...fares, END], [START, ...fares, fares[0]!, END]))).toEqual([["twice", 280]]);
  });
  test("as many lines as possible are paired, not only the nearest", () => {
    const r = run([START, [1, "A", -500], [6, "B", -500], END], [START, [5, "C", -500], [10, "D", -500], END]);
    expect(r.proven).toBe(true);
  });
  test("one deposit for two invoices, and one bill paid in two parts", () => {
    const r = run([START, [9, "ELM LTD", 90000], [12, "PINE LTD", -3000], [13, "PINE LTD", -4000], END], [START, [8, "Elm Ltd invoice 1", 40000], [9, "Elm Ltd invoice 2", 50000], [12, "Pine Ltd", -7000], END]);
    expect(r.proven).toBe(true);
    expect(r.groups.map((g) => [g.bank.length, g.books.length, g.sure])).toEqual([[1, 2, true], [2, 1, true]]);
    const undone = run([START, [9, "ELM LTD", 90000], END], [START, [8, "Elm Ltd invoice 1", 40000], [9, "Elm Ltd invoice 2", 50000], END], { apart: [r.groups[0]!.id] });
    expect(undone.proven).toBe(false);
    holds(undone);
  });
  test("a group that only the amounts suggest is marked to be looked at", () => {
    const r = run([START, [9, "ELM LTD", 90000], END], [START, [8, "Beech", 40000], [9, "Holly", 50000], END]);
    expect(r.groups[0]!.sure).toBe(false);
  });
  test("a cheque paid in three weeks later", () => {
    const r = run([START, [27, "CHEQUE 000102", -7000], END], [START, [4, "Pine, cheque 102", -7000], END]);
    expect([r.proven, r.groups.length]).toEqual([true, 1]);
  });
  test("a cheque from last month that clears this month explains the opening balances", () => {
    const bank: Line[] = [START, [3, "CHEQUE 000099", -7000], END];
    const alone = run(bank, [START, END], undefined, 93000);
    expect([alone.proven, alone.carried.length, alone.causes, alone.doubts.length]).toEqual([false, 1, [], 1]); // probably so, but the export does not show it
    const longer = run(bank, [["2026-10-28", "Pine, cheque 99", -7000], START, END]);
    expect([longer.proven, longer.carried.length]).toEqual([true, 1]);
  });
  test("a card, where the software counts what is owed as plus", () => {
    const books = ledger([START, END]);
    const r = reconcile(joinStatements([statement([START, END])]), { ...books, opening: -books.opening!, closing: -books.closing!, rows: books.rows.map((x) => ({ ...x, amount: -x.amount })) });
    expect(r.proven).toBe(true);
  });
  test("an export of the whole year against one month", () => {
    const r = run([START, END], [["2026-09-03", "Old", -900], START, END, ["2026-12-09", "Later", -100]], undefined, 100900);
    expect([r.proven, r.difference]).toEqual([true, 0]);
  });
});

describe("nothing is called proven without proof", () => {
  test("two mistakes that cancel out", () => {
    const r = run([START, [9, "SHELL LEEDS", -4000], END], [START, [3, "Pine", -4000 - 1], [4, "Elm", 1], END]);
    expect([r.difference, r.proven]).toEqual([0, false]);
  });
  test("an old difference", () => { const r = run([START, END], [START, END], undefined, 100123); expect(found(r)).toEqual([["opening", -123]]); expect(r.proven).toBe(false); });
  test("a typed balance the lines do not lead to", () => {
    const books = { ...ledger([START, END]), closing: 125000 }, r = reconcile(joinStatements([statement([START, END])]), books);
    expect(found(r)).toEqual([["unexplained", -5000]]);
    holds(r);
  });
  test("a statement that does not add up, or prints no balances", () => {
    const s = statement([START, END]);
    const wrong = { ...s, rows: s.rows.map((r, i) => (i ? r : { ...r, amount: r.amount + 100 })) };
    const bad = reconcile(joinStatements([{ ...wrong, check: checkBalances(wrong.rows, wrong.opening, wrong.closing) }]), ledger([START, END]));
    expect([bad.proven, bad.doubts.length]).toEqual([false, 1]);
    const plain = { ...s, opening: null, closing: null, rows: s.rows.map((r) => ({ ...r, balance: null })), check: { status: "unchecked" as const, breaks: [] } };
    const r = reconcile(joinStatements([plain]), ledger([START, END]));
    expect([r.difference, r.proven, r.causes]).toEqual([null, false, []]);
  });
  test("a missing statement is named, and the entries of that time go with it", () => {
    const sep = statement([["2026-09-02", "OAK", 100], ["2026-09-28", "ELM", 200]], 0, "sep.pdf"), nov = statement([START, END], 800, "nov.pdf");
    const books = ledger([["2026-09-02", "Oak", 100], ["2026-09-28", "Elm", 200], ["2026-10-14", "Pine", 500], START, END], 0);
    const r = reconcile(joinStatements([nov, sep]), books);
    expect(found(r)).toEqual([["gap", 0]]);
    expect(r.proven).toBe(false);
    holds(r);
  });
});

test("an entry in the wrong account of the same client", () => {
  const a = run([START, END], [START, [9, "Shell", -4000], END]), b = run([START, [9, "SHELL LEEDS", -4000], END], [START, END]);
  const [x, y] = acrossAccounts([{ name: "Current", result: a }, { name: "Card", result: b }]);
  expect([x!.causes[0]!.kind, x!.causes[0]!.other, y!.causes[0]!.kind, y!.causes[0]!.other]).toEqual(["account", "Card", "account", "Current"]);
});

test("an entry the person called real is not moved to another account", () => {
  const books: Line[] = [START, [10, "Shell", -4000], END], waiting = [run([START, END], books).causes[0]!.key!];
  const results = [{ name: "Current", result: run([START, END], books, { waiting }) }, { name: "Card", result: run([START, [12, "SHELL YORK", -4000], END], [START, END]) }];
  expect(acrossAccounts(results).map((r) => found(r)[0]![0])).toEqual(["late", "missing"]);
});

test("the same payment under another name a day later is in the books only, with a hint", () => {
  const r = run([START, [12, "SCREWFIX", -8820], END], [START, [12, "Screwfix", -8820], [13, "Fixings and tools", -8820], END]);
  expect([found(r), r.causes[0]!.maybe]).toEqual([[["books", 8820]], true]);
});

test("the person can say that a line is only waiting", () => {
  const r = run([START, END], [START, [8, "Pine", -7000], END]);
  expect(run([START, END], [START, [8, "Pine", -7000], END], { waiting: [r.causes[0]!.key!] }).proven).toBe(true);
});

test("slips of the finger, and figures that are simply different", () => {
  for (const [a, b] of [[5490, 4590], [5490, 54900], [5490, 5480], [15490, 1549], [100000, 10000], [23400, 2340]]) expect(isSlip(a!, b!), `${a} ${b}`).toBe(true);
  for (const [a, b] of [[5490, 9999], [1200, 8000], [5490, -4590], [12000, 34000]]) expect(isSlip(a!, b!), `${a} ${b}`).toBe(false);
});

const wages = (...list: number[]): Line[] => list.map((d) => [d, "WAGES SMITH", -40000]);
const OCT = (d: number) => `2026-10-${d}`;

describe("a wrong result is not called proven", () => {
  const S: Line = [1, "OAK LTD", 50000], E: Line = [30, "RENT", -30000];
  test.each<[string, Line[], Line[]]>([
    ["typed by hand, and again by the bank feed a week later", [S, [29, "PINE LTD", -7000], E], [S, [22, "Pine", -7000], [29, "Pine Ltd", -7000], E]],
    ["one of several invoices paid together", [S, [28, "ELM LTD", 90000], E], [S, [27, "Elm inv 1", 40000], [27, "Elm inv 2", 50000], [27, "Elm inv 2", 50000], E]],
    ["both entries before the bank", [S, [29, "PINE LTD", -7000], E], [S, [21, "Pine", -7000], [22, "Pine", -7000], E]],
  ])("entered twice near the end: %s", (_, bank, books) => {
    const r = run(bank, books);
    expect([r.proven, r.causes[0]!.kind]).toEqual([false, "twice"]);
    holds(r);
  });
  test("the next weekly payment is only late, but a person has to say so", () => {
    const books: Line[] = [S, ...wages(20, 27), E], r = run([S, ...wages(20), E], books);
    expect([r.proven, r.causes[0]!.kind, r.causes[0]!.maybe]).toEqual([false, "late", true]);
    expect(run([S, ...wages(20), E], books, { waiting: [r.causes[0]!.key!] }).proven).toBe(true);
  });
  test("a match by amounts alone needs a yes", () => {
    const bank: Line[] = [S, [10, "CASH LEEDS", -2000], [11, "COSTA", -3000], E], books: Line[] = [S, [12, "Dave Builder", -5000], E], r = run(bank, books);
    expect([r.proven, r.causes.length, r.groups[0]!.sure]).toEqual([false, 0, false]);
    expect(run(bank, books, { agreed: [r.groups[0]!.id] }).proven).toBe(true);
    const far = run([S, [2, "SHELL", -2000], E], [S, [29, "Shell", -2000], E]);
    expect([far.proven, far.groups[0]!.sure]).toEqual([false, false]);
  });
  test("a pair whose names differ is listed", () => expect(run([S, [10, "SHELL", -5000], E], [S, [12, "Costa", -5000], E]).loose).toHaveLength(1));
  test("the check ends where the statement does, unless the person says it runs on", () => {
    const bank: Line[] = [[1, "OAK", 50000], [24, "RENT", -30000]], books: Line[] = [...bank, [26, "Shell", -4000]];
    const r = run(bank, books);
    expect([r.to, r.proven, r.causes.length, r.monthEnd]).toEqual(["2026-11-24", true, 0, "2026-11-30"]);
    expect(run(bank, books, { to: "2026-11-30" }).causes[0]!.kind).toBe("late");
    expect(run(bank, books, { to: "2026-12-05" }).proven).toBe(false);
  });
  test("one file on both sides", () => {
    const lines: Line[] = [S, [9, "ELM", 100], E], r = reconcile(joinStatements([statement(lines)]), { ...ledger(lines), file: "nov.pdf" });
    expect([r.difference, r.proven]).toEqual([0, false]);
  });
  test("an old difference is not explained away with any payments that happen to add up", () => {
    const r = run([S, [3, "TESCO", -3000], [5, "SHELL", -2000], [6, "BOOTS", -5000], E], [S, E], undefined, 95000);
    expect([r.proven, r.causes.some((c) => c.kind === "opening")]).toEqual([false, true]);
    holds(r);
  });
});

describe("the start and the end of the period", () => {
  const S: Line = [1, "OAK LTD", 50000], E: Line = [30, "RENT", -30000], CHEQUE: Line = [OCT(28), "Pine chq 102", -7000];
  test("twice last month and forgotten this month is not a payment on its way", () => {
    const r = run([S, [5, "ADOBE", -5698], E], [["2026-10-05", "Adobe", -5698], ["2026-10-06", "Adobe", -5698], S, E], undefined, 100000 + 5698);
    expect([r.difference, r.proven, r.groups[0]!.sure]).toEqual([0, false, false]);
    expect(run([S, [10, "SHELL LEEDS", -5000], E], [["2026-10-05", "Costa", -5000], S, E]).proven).toBe(false);
  });
  test("entered twice near the end, in other words", () => {
    const r = run([S, [28, "SHELL LEEDS", -5000], E], [S, [27, "Shell diesel van", -5000], [28, "Shell Leeds", -5000], E]);
    expect([r.proven, r.causes[0]!.maybe]).toEqual([false, true]);
  });
  test("the bank after a chosen end shows what never arrived", () => {
    const r = run([S, E], [S, [10, "Pine", -7000], E], { to: "2026-11-15" });
    expect([found(r), r.proven]).toEqual([[["books", 7000]], false]);
  });
  test("an old cheque nobody paid in is named, and does not spoil the payments around it", () => {
    const r = run([[2, "ESSO", -4100], [2, "OAK LTD", 50000], E], [CHEQUE, [OCT(31), "Esso", -4100], [OCT(31), "Oak Ltd", 50000], E]);
    expect([found(r), r.causes[0]!.books[0]!.description]).toEqual([[["books", 7000]], "Pine chq 102"]);
    holds(r);
    expect(run([S, E], [CHEQUE, S, E], { waiting: [run([S, E], [CHEQUE, S, E]).causes[0]!.key!] }).proven).toBe(true);
  });
  test("next week's wage is not this week's with a wrong date", () =>
    expect(found(run([S, ...wages(20, 27), E], [S, ...wages(20), E, ["2026-12-04", "Wages Smith", -40000]]))).toEqual([["missing", -40000]]));
});

describe("ordinary books are not called wrong", () => {
  const S: Line = [1, "OAK LTD", 50000], E: Line = [30, "RENT", -30000];
  test("everything entered in one go at the month end", () => {
    const r = run([S, ...wages(6, 13, 20, 27), E], [S, ...wages(30, 30, 30, 30), E]);
    expect([r.causes, r.groups.length]).toEqual([[], 3]);
  });
  test("a payee further away comes before a stranger close by", () => {
    expect(run([S, [3, "SHELL", -5000], [11, "PINE CHQ", -5000], E], [S, [4, "Pine", -5000], E]).causes.map((c) => c.bank[0]!.description)).toEqual(["SHELL"]);
    expect(run([S, [3, "SHELL", -3000], [9, "COSTA", -2000], [27, "HOWDENS", -5000], E], [S, [30, "Shell", -3000], [30, "Costa", -2000], E]).causes.map((c) => c.bank[0]!.description)).toEqual(["HOWDENS"]);
  });
  test("daily tolls that reach the bank two days later", () => {
    const toll = (d: number | string): Line => [d, "DART CHARGE", -250], nov = Array.from({ length: 30 }, (_, i) => toll(i + 1));
    const r = run(nov, [toll(OCT(30)), toll(OCT(31)), ...nov]);
    expect([r.carried.length, r.causes.map((c) => c.kind)]).toEqual([2, ["late", "late"]]);
    holds(r);
  });
  test("a day that two files share leaves no gap", () => {
    const a = statement([S, [20, "TESCO", -1000], [30, "SHELL", -4000]]), b = statement([[30, "SHELL", -4000], [30, "COSTA", -500], ["2026-12-30", "RENT", -900]], a.closing! + 4000, "dec.pdf");
    const r = reconcile(joinStatements([a, b]), ledger([S, [20, "Tesco", -1000], [30, "Shell", -4000], [30, "Costa", -500], ["2026-12-30", "Rent", -900]]));
    expect([r.causes, r.proven]).toEqual([[], true]);
  });
  test("takings of two days before the month, paid in together", () => {
    const r = run([[2, "WORLDPAY", 90000], E], [[OCT(30), "Worldpay", 40000], [OCT(31), "Worldpay", 50000], E]);
    expect([r.causes, r.carried.length]).toEqual([[], 1]);
  });
  test("money in and money out that cross the start together", () => {
    const r = run([[2, "OAK", 5000], [3, "SHELL", -5000], E], [[OCT(30), "Oak", 5000], [OCT(31), "Shell", -5000], E]);
    expect([r.causes, r.carried.length, r.proven]).toEqual([[], 2, true]);
  });
  test("a payment entered a few days late, across the start", () => {
    const oct = statement([[OCT(2), "ELM", 100], [OCT(30), "PINE LTD", -7000]], 0, "oct.pdf"), nov = statement([S, E], oct.closing!, "nov.pdf");
    const books = ledger([[OCT(2), "Elm", 100], S, [2, "Pine Ltd", -7000], E], 0), r = reconcile(joinStatements([oct, nov]), books, { from: "2026-11-01" });
    expect([r.causes, r.settled.length, r.proven]).toEqual([[], 1, true]);
    const alone = reconcile(joinStatements([nov]), books);
    expect([alone.causes, alone.settled.length, alone.proven]).toEqual([[], 1, false]);
  });
  test("entered twice, once on each side of the start", () => {
    const r = run([S, [3, "PINE LTD", -7000], E], [[OCT(28), "Pine Ltd", -7000], S, [3, "Pine Ltd", -7000], E]);
    expect([found(r), r.proven]).toEqual([[["twice", 7000]], false]);
  });
  test("a statement that starts mid-month, with a full year of books", () => {
    const r = run([[5, "OAK", 50000], ["2026-12-04", "RENT", -100]], [[2, "Shell", -4000], [5, "Oak", 50000], ["2026-12-04", "Rent", -100]], undefined, 104000);
    expect([r.causes, r.proven, r.from]).toEqual([[], true, "2026-11-05"]);
  });
  test("next month's wages do not stand in for this month's", () => {
    const dec = "2026-12-04", bank = statement([S, ...wages(6, 13, 20, 27), [dec, "WAGES SMITH", -40000]]), books = ledger([S, ...wages(6, 13, 20), [dec, "Wages Smith", -40000]]);
    expect(found(reconcile(joinStatements([bank]), books, { to: "2026-11-30" }))).toEqual([["missing", -40000]]);
  });
  test("a sale and the fee taken from it", () => {
    const r = run([S, [9, "STRIPE", 9750], E], [S, [8, "Stripe sale", 10000], [8, "Stripe fee", -250], E]);
    expect([r.causes, r.proven]).toEqual([[], true]);
  });
  test("names", () => {
    const kinds = (bank: Line[], books: Line[]) => run([S, ...bank, E], [S, ...books, E]).causes.map((c) => c.kind);
    expect(kinds([[27, "WAGES J SMITH", -40000]], [[27, "Wages Smith", -40000], [27, "Wages Jones", -40000]])).toEqual(["late"]);
    expect(kinds([[9, "HISCOX INSURANCE 2026", -10000]], [[10, "Rates 2026", -10500]])).toEqual(["missing", "books"]);
    expect(kinds([[9, "BP LEEDS", -5490]], [[9, "BP fuel", -4590]])).toEqual(["amount"]);
  });
  test("one entry on the wrong side does not turn the whole ledger round", () => {
    const r = run([[2, "OAK", 100000]], [[2, "Oak", -100000]], undefined, 100000);
    expect(found(r)).toEqual([["sign", 200000]]);
  });
});

test("two years of unrelated lines are worked through in a few seconds", () => {
  const many = (who: string, step: number): Line[] => Array.from({ length: 5000 }, (_, i) => [new Date(Date.UTC(2025, 0, 1) + Math.floor(i / 7) * 86400000).toISOString().slice(0, 10), `${who} ${"abcdefghij"[i % 10]!.repeat(4)}`, -(1000 + ((i * step) % 90007))]);
  const start = Date.now(), r = reconcile(joinStatements([statement(many("bank", 7919), 0)]), ledger(many("books", 6007), 0));
  holds(r);
  const same = (who: string): Line[] => many(who, 0), tolls = reconcile(joinStatements([statement(same("toll"), 0)]), ledger(same("toll"), 0));
  expect(tolls.causes).toEqual([]);
  expect(Date.now() - start).toBeLessThan(8000);
}, 60000);

/** Repeatable random numbers. */
const dice = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const PAYEES = ["SHELL", "TESCO", "SCREWFIX", "HOWDENS", "VODAFONE", "ADOBE", "GREGGS", "AVIVA", "AMAZON", "TRAVIS PERKINS", "OAKFIELD", "HILLSIDE", "PENNINE", "DOYLE", "BRIAR", "FINCH"];

test("2,000 random months with known mistakes: the sum always holds, clean books are proven, damaged ones never are", () => {
  let named = 0, made = 0;
  for (let seed = 1; seed <= 2000; seed++) {
    const r = dice(seed), pick = (n: number) => Math.floor(r() * n), n = 10 + pick(90);
    const bank: Line[] = [[1, "OPENING SALE", 500000], ...Array.from({ length: n }, (): Line => [1 + pick(28), PAYEES[pick(PAYEES.length)]!, (r() < 0.25 ? 1 : -1) * (100 + pick(90000))]), [28, "CLOSING FEE", -111]];
    bank.sort((a, b) => Number(a[0]) - Number(b[0]));
    const books: Line[] = bank.map(([d, who, amount]) => [Math.max(1, Number(d) - pick(3)), `${who[0]}${who.slice(1).toLowerCase()} bill`, amount]);
    const clean = run(bank, books);
    expect(clean.proven, `seed ${seed}`).toBe(true);
    const want: [Kind, number][] = [], damaged = [...books], count = 1 + pick(4), used = new Set<number>();
    for (let k = 0; k < count; k++) {
      const i = 1 + pick(books.length - 2);
      if (used.has(i)) continue;
      used.add(i);
      const [d, who, amount] = books[i]!, kind = pick(3);
      if (kind === 0) { damaged.splice(damaged.indexOf(books[i]!), 1); want.push(["missing", amount]); }
      else if (kind === 1) { damaged.push([d, who, amount]); want.push(["twice", -amount]); }
      else { damaged[damaged.indexOf(books[i]!)] = [d, who, amount * 10]; want.push(["amount", amount - amount * 10]); }
    }
    damaged.sort((a, b) => Number(a[0]) - Number(b[0]));
    const res = run(bank, damaged);
    holds(res);
    expect(res.proven, `seed ${seed}`).toBe(false);
    expect(res.causes.some((c) => c.kind === "unexplained")).toBe(false);
    const got = found(res).map(String);
    for (const w of want) { made++; const at = got.indexOf(String(w)); if (at >= 0) { named++; got.splice(at, 1); } }
  }
  expect(named / made).toBeGreaterThan(0.95);
  console.log("named", (named / made).toFixed(4), "of", made);
}, 60000);

test("one duplicate or one missing entry is never called proven, in 3,000 random months", () => {
  const roll = dice(77), pick = <T,>(list: T[]) => list[Math.floor(roll() * list.length)]!, names = ["Oak Ltd", "Pine Joinery", "Shell", "Tesco", "Wages Smith", "Costa", "Elm Dental", "Vodafone"];
  for (let i = 0; i < 3000; i++) {
    const books: Line[] = Array.from({ length: 6 + Math.floor(roll() * 20) }, () => [1 + Math.floor(roll() * 30), pick(names), (roll() < 0.3 ? 1 : -1) * pick([2000, 2500, 5000, 1000 + Math.floor(roll() * 90000)])] as Line);
    books.push([30, "Rent", -30000]);
    const bank = books.map(([d, n, a]): Line => [Math.min(30, (d as number) + Math.floor(roll() * 3)), n.toUpperCase(), a]);
    const sorted = (l: Line[]) => [...l].sort((x, y) => (x[0] as number) - (y[0] as number)), line = pick(books.slice(0, -1));
    const twice = i % 2 === 0, wrong = twice ? [...books, [Math.min(30, (line[0] as number) + Math.floor(roll() * 9)), line[1], line[2]] as Line] : books.filter((x) => x !== line);
    const r = run(sorted(bank), sorted(wrong));
    holds(r);
    expect(r.proven, JSON.stringify({ line, bank: sorted(bank), wrong: sorted(wrong) })).toBe(false);
  }
});

test("a missing statement does not spoil the months around it", () => {
  const october = statement([["2026-10-05", "OAK LTD", 5000], ["2026-10-29", "RENT", -2000]], 100000, "oct.pdf"), december = statement([["2026-12-02", "OAK LTD", 7000], ["2026-12-30", "RENT", -2000]], 106000, "dec.pdf");
  const books = ledger([["2026-10-05", "Oak Ltd", 5000], ["2026-10-29", "Rent", -2000], ["2026-11-10", "Elm Ltd", 3000], ["2026-12-02", "Oak Ltd", 7000], ["2026-12-30", "Rent", -2000]]), bank = joinStatements([october, december]);
  for (const s of [{ to: "2026-10-31" }, { from: "2026-12-01" }]) { const r = reconcile(bank, books, s); expect([r.difference, found(r)]).toEqual([0, []]); expect(r.proven).toBe(true); }
  // All of it together still needs the statement, and so does the month without one.
  const all = reconcile(bank, books); expect(found(all)).toEqual([["gap", 0]]); holds(all);
  const november = reconcile(bank, books, { from: "2026-11-01", to: "2026-11-30" }); expect(november.proven).toBe(false); expect(november.doubts.join()).toMatch(/32 days before/); holds(november);
});

describe("what the testers of 27 December found", () => {
  const S: Line = [1, "OAK LTD", 50000], wage = (...d: number[]): Line[] => d.map((x) => [x, "S PATEL WAGES", -42000]);
  test("a missing weekly wage is not hidden by the next one", () => {
    for (const books of [wage(1, 8, 15, 29), [...wage(1, 8, 15, 29), [22, "S PATEL WAGES", -24000] as Line], [...wage(1, 8, 15, 29), [22, "S PATEL WAGES", 42000] as Line]]) {
      const r = run([...wage(3, 11, 18, 25), [30, "OAK LTD", 90000]], [...books, [30, "Oak Ltd", 90000]]);
      expect(r.proven).toBe(false); holds(r);
    }
  });
  test("one entry on the wrong side in an account that starts at nothing", () => {
    const r = run([[5, "OAK LTD", 50000]], [[5, "Oak Ltd", -50000]], {}, 0), s = reconcile(joinStatements([statement([[5, "OAK LTD", 50000]], 0)]), ledger([[5, "Oak Ltd", -50000]], 0));
    expect([r.proven, s.proven]).toEqual([false, false]);
  });
  test("a payment the books have weeks later is not simply added again", () => {
    const r = run([S, [10, "HOWDENS", -6000], END], [S, END, ["2026-12-12", "Howdens", -6000]]);
    expect(r.causes.map((c) => [c.kind, c.since])).toEqual([["missing", "2026-12-12"]]);
  });
  test("a second purchase near the end may be real", () => {
    const r = run([S, [26, "SHELL", -2000], END], [S, [26, "Shell", -2000], [29, "Shell", -2000], END]);
    expect(r.causes.map((c) => [c.kind, c.maybe])).toEqual([["twice", true]]);
  });
  test("the period the statement prints counts, not its first and last line", () => {
    const s = { ...statement([[4, "OAK LTD", 5000], [26, "RENT", -2000]]), period: ["2026-11-01", "2026-11-30"] as [string, string] };
    const r = reconcile(joinStatements([s]), ledger([[4, "Oak Ltd", 5000], [26, "Rent", -2000], [28, "Shell", -300]]));
    expect([r.from, r.to, r.printed, r.monthEnd, found(r)]).toEqual(["2026-11-01", "2026-11-30", true, undefined, [["late", 300]]]);
  });
  test("a later month points at the month with the mistake", () => {
    const r = run([["2026-10-05", "OAK LTD", 5000], ["2026-10-20", "RENT", -2000], S, END], [["2026-10-05", "Oak Ltd", 5000], S, END], { from: "2026-11-01" });
    expect(r.causes.map((c) => [c.kind, c.earlier])).toEqual([["opening", "2026-10"]]);
  });
  test("money in and a weekly wage that both cross the first of the month", () => {
    const wage = (d: string | number): Line => [d, "S PATEL WAGES", -42000];
    const r = run([["2026-10-02", "OAK LTD", 5000], wage(2), [3, "FINCH STUDIO", 100000], wage(9), wage(16), wage(23), [28, "RENT", -9000]], [["2026-10-02", "Oak Ltd", 5000], wage("2026-10-30"), ["2026-10-31", "Finch Studio", 100000], wage(6), wage(13), wage(20), wage(27), [28, "Rent", -9000]], { from: "2026-11-01" });
    expect(found(r)).toEqual([["late", 42000]]);
  });
  test("a date range that is not the statement's own is not its period", () => {
    const rows: Line[] = [[3, "OAK LTD", 5000], [10, "SHELL", -2000], [27, "RENT", -900]];
    for (const period of [["2025-12-01", "2026-11-30"], ["2026-04-06", "2027-04-05"], ["2026-11-01", "2027-01-31"]] as [string, string][]) {
      const bank = joinStatements([{ ...statement(rows), period }]);
      expect([bank.starts, bank.ends]).toEqual([undefined, undefined]);
    }
  });
  test("a period that starts on the closing day of the statement before", () => {
    const s = { ...statement([[2, "OAK LTD", 5000], [10, "SHELL", -2000], [28, "RENT", -900]]), period: ["2026-10-31", "2026-11-30"] as [string, string] }, o = s.opening!;
    const books: Line[] = [["2026-10-31", "Howdens", -6000], ["2026-10-31", "Tesco", -2500], [2, "Oak Ltd", 5000], [10, "Shell", -2000], [28, "Rent", -900]];
    const r = reconcile(joinStatements([s]), ledger(books, o + 8500));
    expect([r.proven, r.causes]).toEqual([true, []]); holds(r);
  });
  test("two people on the same wage, and a wage paid only twice so far", () => {
    const w = (d: number, who: string): Line => [d, `${who} WAGES`, -42000], fee: Line = [30, "FEE", -500];
    const two = run([w(6, "SMITH"), w(6, "DOYLE"), w(13, "SMITH"), w(13, "DOYLE"), w(20, "SMITH"), w(20, "DOYLE"), fee], [w(6, "SMITH"), w(6, "DOYLE"), w(13, "SMITH"), w(13, "DOYLE"), w(20, "DOYLE"), w(27, "SMITH"), w(27, "DOYLE"), fee]);
    expect(two.groups.some((g) => !g.sure)).toBe(true);
    expect(run([w(13, "SMITH"), w(20, "SMITH"), fee], [w(13, "SMITH"), w(27, "SMITH"), fee]).proven).toBe(false);
  });
  test("the next rent is not this one with a wrong date", () => {
    const rent = (d: string | number): Line => [d, "HARROW RENT", -95000];
    const r = run([rent(1), S, END, rent("2026-12-01")], [S, END, rent("2026-12-01")], { to: "2026-11-30" });
    expect(r.causes.map((c) => [c.kind, c.since])).toEqual([["missing", undefined]]);
  });
  test("pairs put together by hand come before every rule", () => {
    const bank: Line[] = [S, [9, "CARD 4471", -7350], END], books: Line[] = [S, [20, "Builders Yard", -7530], END];
    const a = run(bank, books), id = `${a.causes.find((c) => c.kind === "missing")!.id.slice(9)} + ${a.causes.find((c) => c.kind === "books" || c.kind === "late")!.key}`;
    const r = run(bank, books, { joined: [id] });
    expect(r.causes.map((c) => [c.kind, c.effect])).toEqual([["amount", 180]]); holds(r);
    const same = run(bank, [S, [28, "Builders Yard", -7350], END], {}), key = `bank|2026-11-09|-7350|CARD 4471|1 + books|2026-11-28|-7350|Builders Yard|1`;
    expect(same.proven).toBe(false);
    expect(run(bank, [S, [28, "Builders Yard", -7350], END], { joined: [key] }).proven).toBe(true);
  });
  test("a wider window accepts later dates without a question", () => {
    const bank: Line[] = [S, [5, "CARD 1", -7350], END], books: Line[] = [S, [13, "Builders Yard", -7350], END];
    expect([run(bank, books).proven, run(bank, books, { near: 10 }).proven]).toEqual([false, true]);
  });
});

test("a typed balance that the export contradicts proves nothing", () => {
  const books = { ...ledger([START, END], 105000) }, r = reconcile(joinStatements([statement([START, END])]), books, { booksClosing: 120000 });
  expect([r.proven, r.difference, r.doubts.length]).toEqual([false, 0, 1]);
  expect(reconcile(joinStatements([statement([START, END])]), { ...books, opening: null, closing: null }, { booksClosing: 120000 })).toMatchObject({ proven: true, typedBooks: true });
});

test("an export that runs the other way is turned round and says so", () => {
  const lines: Line[] = [START, [5, "SHELL", -4000], [9, "TESCO", -3000], [12, "BT", -2500], [20, "ELM LTD", 9000], END], books = ledger(lines), over = { ...books, opening: -100000, closing: -books.closing!, rows: books.rows.map((r) => ({ ...r, amount: -r.amount })) };
  expect(reconcile(joinStatements([statement(lines)]), over)).toMatchObject({ proven: true, turned: true });
});

describe("what a fourth review found", () => {
  const months = (statements: [Line[], number][], books: Line[], settings?: Settings, opening = 100000) => reconcile(joinStatements(statements.map(([lines, open], i) => statement(lines, open, `${i}.pdf`))), ledger(books, opening), settings);
  const GAS = "BRITISH GAS 850012345";
  test("the reference of a direct debit does not carry a month's bill to the next", () => {
    const oct: Line[] = [["2026-10-02", "OAK", 50000], ["2026-10-15", GAS, -6000], ["2026-10-29", "RENT", -30000]], nov: Line[] = [[2, "OAK", 50000], [16, GAS, -6000], [29, "RENT", -30000]];
    const books: Line[] = [...oct, ["2026-10-16", GAS, -6000], nov[0]!, nov[2]!];
    for (const s of [undefined, { from: "2026-11-01" }]) expect(months([[oct, 100000], [nov, 114000]], books, s).proven).toBe(false);
  });
  test("a cheque is still followed by its number", () => {
    const r = months([[[START, END], 100000], [[["2026-12-20", "CHEQUE 000104", -7000]], 120000]], [START, [8, "Pine cheque 104", -7000], END]);
    expect([r.proven, r.difference]).toEqual([true, 0]);
  });
  test("a month without a statement is said, also when the balances agree", () => {
    const oct: Line[] = [["2026-10-04", "TAKINGS", 90000], ["2026-10-29", "SWEEP", -90000]], nov: Line[] = [[4, "TAKINGS", 80000], [29, "SWEEP", -80000]], dec: Line[] = [["2026-12-04", "TAKINGS", 70000], ["2026-12-29", "SWEEP", -70000]];
    const without = months([[oct, 0], [dec, 0]], [...oct, ...dec], undefined, 0);
    expect([without.proven, found(without)]).toEqual([false, [["gap", 0]]]);
    const withIt = months([[oct, 0], [dec, 0]], [...oct, ...nov, ...dec], undefined, 0);
    expect([withIt.proven, found(withIt), withIt.causes[0]!.books.length]).toEqual([false, [["gap", 0]], 2]);
    for (const s of [{ to: "2026-10-31" }, { from: "2026-12-01" }]) expect(months([[oct, 0], [dec, 0]], [...oct, ...dec], s, 0).proven).toBe(true);
    expect(months([[oct, 0], [nov, 0], [dec, 0]], [...oct, ...nov, ...dec], undefined, 0).proven).toBe(true);
  });
  test("a card that shows spending as a plus takes a typed balance the same way", () => {
    const bank: Line[] = [[2, "SHELL", -5000], [5, "AMAZON", -4000], [9, "TFL", -3000], [12, "TESCO", -6000], [20, "COSTA", -7000]], rows = rowsOf(bank.map(([d, t, n]) => [d, t, -n]));
    const at = (booksClosing: number) => reconcile(joinStatements([statement(bank, 0)]), { ...ledger([], 0), rows, opening: null, closing: null }, { booksClosing });
    expect([at(25000).proven, at(25000).booksClosing]).toEqual([true, -25000]);
    expect(at(-25000).proven).toBe(true);
    // A cash book with money out under Debit, on a current account: the sign that was typed stays.
    const current: Line[] = [START, ...bank], turnedRows = rowsOf(current.map(([d, t, n]) => [d, t, -n]));
    const own = (booksClosing: number, rows = turnedRows) => reconcile(joinStatements([statement(current)]), { ...ledger([], 0), rows, opening: null, closing: null }, { booksClosing });
    expect(own(125000).proven).toBe(true);
    expect(found(own(132000, turnedRows.slice(0, -1)))).toEqual([["missing", -7000]]);
  });
  test("a printed month counts to its last day when the account was quiet", () => {
    const s = { ...statement([START, [20, "PINE", -5000]]), period: ["2026-11-01", "2026-11-30"] as [string, string] };
    const r = reconcile(joinStatements([s]), ledger([START, [20, "Pine", -5000], [21, "Elm", -9999]]));
    expect([r.to, found(r), r.proven]).toEqual(["2026-11-30", [["late", 9999]], true]);
  });
  test("the next statement shows that an entry was not entered twice", () => {
    const oct: Line[] = [["2026-10-01", "OAK", 50000], ["2026-10-29", "TFL TRAVEL", -280], ["2026-10-30", "TFL TRAVEL", -280]], nov: Line[] = [[2, "TFL TRAVEL", -280], [20, "PINE", -900]];
    const books: Line[] = [...oct, ["2026-10-31", "TFL TRAVEL", -280], nov[1]!], r = months([[oct, 100000], [nov, 149440]], books, { to: "2026-10-31" });
    expect([found(r), r.proven]).toEqual([[["late", 280]], true]);
    // With an entry of its own for the line in November, it was.
    expect(found(months([[oct, 100000], [nov, 149440]], [...books, nov[0]!], { to: "2026-10-31" }))).toEqual([["twice", 280]]);
  });
  test("the export of the books among the statements proves nothing", () => {
    const lines: Line[] = [START, [9, "SHELL", -4000], END], twice: Line[] = [...lines, [29, "RENT", -30000]], books = { ...ledger(twice), file: "books.csv" };
    const r = reconcile(joinStatements([statement(lines), statement(twice, 100000, "books.csv")]), books);
    expect([r.proven, r.doubts.some((d) => /holds the same lines as the export/.test(d))]).toEqual([false, true]);
  });
});

describe("what a fifth review found", () => {
  const months = (statements: [Line[], number][], books: Line[], settings?: Settings, opening = 100000) => reconcile(joinStatements(statements.map(([lines, open], i) => statement(lines, open, `${i}.pdf`))), ledger(books, opening), settings);
  const feb = (d: number) => `2026-02-${String(d).padStart(2, "0")}`, mar = (d: number) => `2026-03-${String(d).padStart(2, "0")}`;
  test("a wage entered twice does not take the place of the next one without a word", () => {
    const jan = (d: number) => `2026-01-${String(d).padStart(2, "0")}`, wage = (d: string): Line => [d, "J SMITH WAGES", -42000];
    const bank: Line[] = [[jan(2), "OAK", 90000], wage(jan(9)), wage(jan(16)), wage(jan(23)), wage(jan(30)), [jan(31), "FEE", -500]];
    const r = run(bank, [bank[0]!, wage(jan(9)), wage(jan(16)), wage(jan(23)), wage(jan(24)), bank[5]!, wage("2026-02-01")]);
    expect(r.proven).toBe(false);
  });
  test("a payment of the last day, dated the first in the books, is not entered twice", () => {
    const coffee = (d: string): Line => [d, "COSTA", -450];
    const a: Line[] = [[feb(3), "OAK", 90000], ...[7, 14, 21, 28].map((d) => coffee(feb(d)))], b: Line[] = [[mar(2), "OAK", 70000], coffee(mar(7)), coffee(mar(14)), [mar(21), "RENT", -30000], [mar(30), "SHELL", -3000]];
    const books = [...a.slice(0, -1), coffee(mar(1)), ...b], r = months([[a, 100000], [b, 188200]], books, { from: mar(1) });
    expect([found(r), r.settled.length]).toEqual([[], 1]);
    expect(r.proven).toBe(true);
  });
  test("an old cheque and a late entry over one month end are both followed", () => {
    const a: Line[] = [[feb(3), "OAK", 90000], [feb(28), "SCREWFIX", -3800]], b: Line[] = [[mar(2), "OAK", 70000], [mar(10), "CHEQUE 000116", -8800], [mar(21), "RENT", -30000], [mar(30), "SHELL", -3000]];
    const r = months([[a, 100000], [b, 186200]], [a[0]!, [feb(24), "Chq 000116", -8800], [mar(2), "Screwfix", -3800], b[0]!, b[2]!, b[3]!], { from: mar(1) });
    expect([found(r), r.proven]).toEqual([[], true]);
  });
  test("a person can say that nothing happened in a month without a statement", () => {
    const jan: Line[] = [["2026-01-05", "OAK", 90000]], late: Line[] = [[mar(5), "OAK", 90000]], at = (settings?: Settings, more: Line[] = []) => months([[jan, 100000], [late, 190000]], [...jan, ...more, ...late], settings);
    const gap = at().causes[0]!;
    expect(gap.calm).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect([at({ agreed: [gap.id] }).proven, at({ agreed: [gap.id] }).quiet.length]).toEqual([true, 1]);
    // Not when the books have something in it.
    expect(at({ agreed: [gap.id] }, [[feb(3), "ELM", 100], [feb(4), "PINE", -100]]).proven).toBe(false);
  });
});

describe("what a sixth review found", () => {
  const jun = (d: number) => `2026-06-${String(d).padStart(2, "0")}`, wage = (d: string): Line => [d, "J SMITH WAGES", -42000];
  test("a forgotten wage is not hidden by the next one when wages are entered early", () => {
    const r = run([[jun(2), "OAK LTD", 300000], ...[3, 10, 17, 24].map((d) => wage(jun(d))), [jun(30), "BANK CHARGE", -500]], [wage("2026-05-31"), [jun(2), "Oak Ltd", 300000], ...[7, 21, 28].map((d) => wage(jun(d))), [jun(30), "Bank charge", -500]]);
    expect(r.proven).toBe(false);
  });
  test("two copies that both wait are asked about", () => {
    const bank: Line[] = [START, [30, "BANK CHARGE", -500]], rent: Line = [29, "Harrow Estates rent", -85000];
    const r = run(bank, [...bank, rent, rent]);
    expect([r.proven, r.causes.every((c) => c.kind === "late" && c.maybe)]).toEqual([false, true]);
    expect(run(bank, [...bank, rent]).proven).toBe(true);
  });
  test("wages entered days before the bank pays them: the newest is the one that waits", () => {
    const bank: Line[] = [[jun(2), "OAK LTD", 300000], ...[5, 12, 19, 26].map((d) => wage(jun(d))), [jun(30), "BANK CHARGE", -500]];
    const r = run(bank, [bank[0]!, ...[1, 8, 15, 22, 29].map((d) => wage(jun(d))), bank[5]!]);
    expect(r.causes.map((c) => [c.kind, c.books[0]!.date])).toEqual([["late", jun(29)]]);
  });
  test("two bills of the days before the only statement are not mistakes", () => {
    const books: Line[] = [["2026-10-20", "Oak", 100000], [2, "Shell", -4000], [2, "Screwfix", -5000], [2, "OAK", 90000], [16, "ELM", 30000], [30, "CHARGE", -500]];
    const r = reconcile(joinStatements([statement([[2, "OAK", 90000], [16, "ELM", 30000], [30, "CHARGE", -500]], 91000)]), ledger(books, 0));
    expect([found(r), r.proven, r.settled.length]).toEqual([[], false, 2]);
    expect(r.doubts.join()).toMatch(/2 entries of the first days/);
  });
  test("a wage entered twice does not stand in for the last one", () => {
    const mar = (d: number) => `2026-03-${String(d).padStart(2, "0")}`, bank: Line[] = [3, 10, 17, 24, 31].map((d) => wage(mar(d)));
    const r = run([[mar(1), "OAK", 500000], ...bank], [[mar(1), "OAK", 500000], ...[5, 5, 12, 19, 26].map((d) => wage(mar(d))), wage("2026-04-02")]);
    expect(r.proven).toBe(false);
  });
  test("takings and a card fee on their way over a month end", () => {
    const a: Line[] = [START, [jun(30), "RENT", -5000]], b: Line[] = [["2026-07-01", "SUMUP PAYMENTS", 49679], ["2026-07-20", "RENT", -5000]];
    a[0] = [jun(2), "OAK LTD", 50000];
    const books: Line[] = [...a, [jun(30), "SumUp takings", 50533], [jun(30), "SumUp fee", -854], b[1]!];
    const at = (s?: Settings) => reconcile(joinStatements([statement(a), statement(b, 145000, "jul.pdf")]), ledger(books), s);
    expect([at({ to: jun(30) }), at({ from: "2026-07-01" }), at()].map((r) => [r.causes.every((c) => c.kind === "late"), r.proven])).toEqual([[true, true], [true, true], [true, true]]);
  });
});

describe("what a seventh review found", () => {
  const nov = (d: number) => `2026-11-${String(d).padStart(2, "0")}`, dec = (d: number) => `2026-12-${String(d).padStart(2, "0")}`;
  const oak: Line = [nov(1), "OAK", 50000], rent: Line = [nov(30), "RENT", -30000];
  const month = (bank: Line[], books: Line[]) => run([oak, ...bank, rent], [oak, ...books, rent]);
  /** One month out of statements that go on. */
  const upTo = (bank: Line[], books: Line[]) => reconcile(joinStatements([statement(bank)]), ledger(books), { to: nov(30) });
  test("a payment that never left is not excused by the one of the next month", () => {
    const later: Line = [dec(24), "SAVINGS", -50000], end: Line = [dec(31), "CHARGE", -500];
    const r = upTo([oak, rent, later, end], [oak, [nov(24), "Savings", -50000], rent, later, end]);
    expect([found(r).length, r.causes[0]!.kind, r.proven]).toEqual([1, "books", false]);
    expect(upTo([oak, rent, [dec(2), "SAVINGS", -50000], end], [oak, [nov(29), "Savings", -50000], rent, end]).proven).toBe(true);
  });
  test("a payment entered as one sum and as its parts", () => {
    const parts: Line[] = [[nov(27), "Pine Ltd inv 11", -30000], [nov(27), "Pine Ltd inv 12", -40000]], one: Line = [nov(27), "PINE LTD", -70000];
    for (const r of [month([one], [one, ...parts]), month(parts, [...parts, one]), month([[nov(27), "STRIPE", 9750]], [[nov(27), "Stripe", 9750], [nov(27), "Stripe sale", 10000], [nov(27), "Stripe fee", -250]])]) expect(r.proven).toBe(false);
  });
  test("the same invoice or cheque number twice is asked about, and other numbers are other bills", () => {
    const bill = (d: number, n: number): Line => [nov(d), `Pine Ltd INV-${n}`, -14200];
    expect(month([bill(12, 2041)], [bill(12, 2041), bill(28, 2041)]).proven).toBe(false);
    expect(month([bill(10, 2148)], [bill(10, 2148), bill(14, 2149)]).causes.map((c) => c.kind)).toEqual(["books"]);
  });
  test("bills paid together and takings that both cross the first day", () => {
    const books: Line[] = [[nov(30), "Travis Perkins bill 1", -24500], [nov(30), "Travis Perkins bill 2", -40000], [nov(30), "Stripe sale", 25500], [nov(30), "Stripe fee", -500], [dec(10), "ELM", 1000], [dec(31), "CHARGE", -500]];
    const r = reconcile(joinStatements([statement([[dec(1), "TRAVIS PERKINS", -64500], [dec(2), "STRIPE", 25000], [dec(10), "ELM", 1000], [dec(31), "CHARGE", -500]])]), ledger(books));
    expect([found(r), r.proven, r.carried.length]).toEqual([[], true, 2]);
  });
  test("a payout with a fee for each sale, and with a refund", () => {
    const sales: Line[] = [[nov(11), "Stripe sale", 12000], [nov(11), "Stripe sale", 20000]];
    expect(found(month([[nov(12), "STRIPE PAYOUT", 31210]], [...sales, [nov(11), "Stripe fee", -290], [nov(11), "Stripe fee", -500]]))).toEqual([]);
    expect(found(month([[nov(12), "STRIPE PAYOUT", 27200]], [...sales, [nov(11), "Stripe refund", -4000], [nov(11), "Stripe fee", -800]]))).toEqual([]);
  });
  test("a fare entered twice on the last day of the export", () => {
    const tfl = (day: string): Line => [day, "TFL", -280], bank = [oak, tfl(nov(28)), tfl(nov(30)), tfl(dec(1)), [dec(20), "CHARGE", -500] as Line];
    expect(upTo(bank, [oak, tfl(nov(28)), tfl(nov(30)), tfl(nov(30))]).proven).toBe(false);
  });
  test("a single bill does not take the payment of two others", () => {
    const tp = (d: number, p: number): Line => [nov(d), "Travis Perkins", p];
    expect(month([tp(2, -34500), tp(14, -50200)], [tp(2, -18900), tp(2, -15600), tp(11, -34500), tp(11, -15700)]).proven).toBe(true);
  });
});

describe("what an eighth review found", () => {
  const dec = (d: number) => `2026-12-${String(d).padStart(2, "0")}`, elm: Line = [dec(10), "ELM", 1000], end: Line = [dec(31), "CHARGE", -500];
  const december = (bank: Line[], books: Line[]) => reconcile(joinStatements([statement([...bank, elm, end])]), ledger([...books, elm, end]));
  test("one receipt for invoices of both sides of the first day", () => {
    const r = december([[dec(2), "OAKFIELD LTD", 80000]], [["2026-11-30", "Oakfield Ltd invoice 101", 50000], [dec(1), "Oakfield Ltd invoice 102", 30000]]);
    expect([found(r), r.proven]).toEqual([[], true]);
    expect(found(december([[dec(3), "STRIPE", 19700]], [["2026-11-30", "Stripe sale", 10000], [dec(2), "Stripe sale", 10000], [dec(2), "Stripe fee", -300]]))).toEqual([]);
  });
  test("a match made by hand counts in each month, not only in all of them together", () => {
    const bank: Line[] = [["2026-04-02", "OAK", 100000], ["2026-04-30", "CHARGE", -500], ["2026-05-26", "ACME", -7770], ["2026-05-31", "CHARGE", -600]];
    const books: Line[] = [bank[0]!, ["2026-04-04", "Zed supplies", -7770], bank[1]!, bank[3]!], s = joinStatements([statement(bank)]), l = ledger(books);
    const all = reconcile(s, l), miss = all.causes.find((c) => c.kind === "missing")!, other = all.causes.find((c) => c.kind === "books")!, joined = [`${miss.id.slice(9)} + ${other.key}`];
    expect([{}, { to: "2026-04-30" }, { from: "2026-05-01" }].map((d) => reconcile(s, l, { ...d, joined }).proven)).toEqual([true, true, true]);
  });
});
