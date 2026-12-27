import { expect, test } from "vitest";
import { addAccount, addStatement, changeAccount, checkJob, chooseLedger, clearEnd, corrections, join, leftOver, monthStates, monthsOf, newJob, noteOf, partnersOf, removeAccount, removeLedgers, removeStatement, sameNames, sampleJob, setLedgers, setSettings, sign, signsOf, swapStatement, toggleApart, toggleFixed, toggleWaiting, wholeOf, writeNote, type Account, type Job } from "../src/core/job";
import { proofOf } from "../src/core/proof";
import { joinStatements } from "../src/core/bank";
import { checkBalances } from "../src/core/check";
import { sampleAccount } from "../src/core/sample";
import type { Statement } from "../src/core/types";
import { inWords } from "../src/core/words";

const first = (j: Job) => checkJob(j)[0]!;
const edit = (j: Job, f: Parameters<typeof changeAccount>[2]) => changeAccount(j, 1, f);

test("marking causes as fixed counts down to nothing, but only a new export proves it", () => {
  let j = sampleJob();
  const { result } = first(j), r = result!;
  expect(leftOver(r, [])).toBe(41260);
  for (const c of r.causes) j = edit(j, (a) => toggleFixed(a, c.id));
  expect(leftOver(r, first(j).account.fixed)).toBe(0);
  expect(first(j).result!.proven).toBe(false);

  // The corrected books, as a new export.
  const { ledger, statements } = sampleAccount(), rows = statements[0]!.rows.map((x) => ({ ...x, balance: null }));
  j = edit(j, (a) => setLedgers(a, [{ ...ledger, rows, closing: statements[0]!.closing }]));
  const now = first(j);
  expect(now.result!.proven).toBe(true);
  expect(now.account.fixed).toEqual([]);
  const put = corrections(now.account, now.result!);
  expect(put !== null && put !== "other" && put.done.map((c) => inWords(c).who)).toEqual(["BRITISH GAS DD", "TOOLSTATION REFUND", "Harlow Homes, invoice 118", "Screwfix"]);
  // A second new export still remembers the first check.
  expect(edit(j, (a) => setLedgers(a, [{ ...ledger, rows: ledger.rows.slice(0, 20) }])).accounts[0]!.first!.ledger.closing).toBe(ledger.closing);
});

test("corrections are only listed when they lead from the old balance to the new one", () => {
  const j = sampleJob(), { ledger } = sampleAccount();
  const other = edit(j, (a) => setLedgers(a, [{ ...ledger, rows: ledger.rows.slice(1), closing: ledger.closing! - ledger.rows[0]!.amount }]));
  expect(corrections(first(other).account, first(other).result!)).toBe("other");
});

test("a statement is refused when it is here already or belongs to another account", () => {
  const { statements: [s] } = sampleAccount(), a = sampleJob().accounts[0]!;
  expect(() => addStatement(a, { ...s!, file: "copy.pdf" })).toThrow(/already here/);
  expect(() => addStatement(a, { ...s!, file: "b.pdf", account: "ending 9999", rows: s!.rows.slice(1) })).toThrow(/another account of this client/);
});

test("the account of an export with several is chosen by its payments, whichever file came first", () => {
  const { statements, ledger } = sampleAccount(), savings = { ...ledger, account: "Savings", rows: [{ date: "2026-11-02", description: "Interest", amount: 5, balance: null }] };
  const empty = newJob("x").accounts[0]!;
  expect(addStatement(setLedgers(empty, [savings, ledger]), statements[0]!).chosen).toBe(1);
  expect(setLedgers(addStatement(empty, statements[0]!), [savings, ledger]).chosen).toBe(1);
  expect(chooseLedger(setLedgers(empty, [savings, ledger]), 1).chosen).toBe(1);
});

test("a person can say a line is real and waiting, and that two lines are different payments", () => {
  let j = sampleJob();
  const twice = first(j).result!.causes.find((c) => c.kind === "twice")!, typed = first(j).result!.causes.find((c) => c.kind === "amount")!;
  j = edit(j, (a) => toggleWaiting(a, twice.key!));
  expect(first(j).result!.causes.find((c) => c.key === twice.key)!.kind).toBe("late");
  j = edit(j, (a) => toggleApart(a, typed.id.slice("amount: ".length)));
  expect(first(j).result!.causes.map((c) => c.kind).sort()).toEqual(["books", "late", "missing", "missing", "missing"]);
  j = edit(j, (a) => setSettings(a, { apart: [] }));
  expect(first(j).result!.causes.some((c) => c.kind === "amount")).toBe(true);
});

test("removing the last account leaves an empty one, and ids are never used twice", () => {
  let j = addAccount(newJob("x"));
  j = removeAccount(removeAccount(j, 1), 2);
  expect(j.accounts.map((a) => a.id)).toEqual([3]);
});

test("a chosen month goes when its statement does", () => {
  const a = sampleJob().accounts[0]!, s = a.statements[0]!, later = { ...s, file: "dec.pdf", rows: s.rows.map((r) => ({ ...r, date: r.date.replace("-11-", "-12-") })) };
  const december = setSettings({ ...a, statements: [s, later] }, { from: "2026-12-01" });
  expect(removeStatement(december, 1).settings).toEqual({});
  expect(removeStatement(december, 0).settings).toEqual({ from: "2026-12-01" });
});

test("a file with other payments of the same days is another account, also without a number", () => {
  const { statements: [s] } = sampleAccount(), a = sampleJob().accounts[0]!;
  const card = { ...s!, file: "card.pdf", account: null, rows: s!.rows.map((r) => ({ ...r, description: `CARD ${r.description}`, amount: r.amount + 1, balance: null })) };
  expect(() => addStatement(a, card)).toThrow(/looks like another account/);
});

test("a typed balance goes when the last day moves", () => {
  const typed = setSettings(sampleJob().accounts[0]!, { booksClosing: 5 });
  expect(setSettings(typed, { to: "2026-11-28" }).settings).toEqual({ to: "2026-11-28" });
  expect(setSettings(setSettings(typed, { to: "2026-11-28" }), { booksClosing: 6 }).settings.booksClosing).toBe(6);
  expect(removeStatement(typed, 0).settings.booksClosing).toBeUndefined();
});

test("\"not at the bank yet\" was said about one day, and goes when the day moves", () => {
  const a = toggleWaiting(sampleJob().accounts[0]!, "x");
  expect(setSettings(a, { to: "2026-12-31" }).settings.waiting).toBeUndefined();
  expect(removeStatement(a, 0).settings.waiting).toBeUndefined();
});

const december = (): Statement => {
  const { statements: [s] } = sampleAccount();
  let run = s!.closing!;
  const rows = [["2026-12-01", "PINE LTD", -7000], ["2026-12-07", "SHELL YORK", -4410], ["2026-12-14", "TRAINLINE", -6240], ["2026-12-23", "PAYROLL", -50000]].map(([date, description, amount]) => ({ date: date as string, description: description as string, amount: amount as number, balance: (run += amount as number) }));
  return { ...s!, file: "dec.pdf", opening: s!.closing, closing: run, rows, check: checkBalances(rows, s!.closing, run) };
};
const right = (...list: Statement[]) => ({ ...sampleAccount().ledger, opening: list[0]!.opening, closing: list.at(-1)!.closing, rows: list.flatMap((s) => s.rows.map((r) => ({ ...r, balance: null }))) });

test("the next month is checked when its statement comes, also after an end date was chosen", () => {
  const { statements: [nov] } = sampleAccount(), a = { ...sampleJob().accounts[0]!, ledgers: [right(nov!)] };
  const chosen = setSettings(a, { to: "2026-11-30" });
  expect(addStatement(chosen, december()).settings.to).toBeUndefined();
  // An end chosen inside the statements was meant, so it stays and the page says that they go on.
  const inside = setSettings(addStatement(a, december()), { to: "2026-12-10" });
  expect(checkJob({ ...sampleJob(), accounts: [inside] })[0]!.result!.goesOn).toBe("2026-12-23");
});

test("days the export does not reach are not mistakes, and not corrections later", () => {
  const { statements: [nov] } = sampleAccount(), dec = december();
  const a = addStatement({ ...sampleJob().accounts[0]!, ledgers: [right(nov!)] }, dec), was = checkJob({ ...sampleJob(), accounts: [a] })[0]!.result!;
  expect(was.short).toEqual({ first: nov!.rows[0]!.date, last: nov!.rows.at(-1)!.date });
  expect(inWords(was.causes.find((c) => c.bank[0]!.description === "PAYROLL")!).todo).toMatch(/^Your export has no entries/);
  const after = setLedgers(a, [right(nov!, dec)]), now = checkJob({ ...sampleJob(), accounts: [after] })[0]!.result!;
  expect([now.proven, corrections(after, now)]).toEqual([true, null]);
});

test("two leftover lines can be put together by hand, and taken apart again", () => {
  const a0 = sampleJob().accounts[0]!, l = a0.ledgers[0]!;
  // British Gas is in the books under another name, with another amount and three weeks later.
  let a: Job["accounts"][0] = { ...a0, ledgers: [{ ...l, closing: l.closing! - 20000, rows: [...l.rows, { date: "2026-11-16", description: "Heating, workshop", amount: -20000, balance: null }] }] };
  const check = () => checkJob({ ...sampleJob(), accounts: [a] })[0]!.result!;
  const gas = check().causes.find((c) => c.bank[0]?.description === "BRITISH GAS DD")!, p = partnersOf(check(), gas)!;
  expect(p.list[0]!.row.description).toBe("Heating, workshop");
  a = join(a, p.mine, p.list[0]!.key);
  const both = check().causes.find((c) => c.bank[0]?.description === "BRITISH GAS DD")!;
  expect([both.kind, both.effect]).toEqual(["amount", 1360]);
  a = toggleApart(a, a.settings.joined![0]!);
  expect([a.settings.joined, check().causes.some((c) => c.kind === "amount" && c.bank[0]!.description === "BRITISH GAS DD")]).toEqual([[], false]);
});

test("a name belongs to the figures of that moment", () => {
  const j = sampleJob(), r = first(j).result!, print = (x: Account, now = r) => proofOf({ client: "", name: "", account: x, result: now, today: "2026-12-04" }).print, a = sign(j.accounts[0]!, r, "prepared", " A Khan ", "2026-12-04", print(j.accounts[0]!));
  expect(signsOf(a, r, print(a))).toEqual([{ as: "prepared", by: "A Khan", on: "2026-12-04", old: false }]);
  const later = toggleApart(a, r.causes.find((c) => c.kind === "amount")!.id.slice(8)), now = checkJob({ ...j, accounts: [later] })[0]!.result!;
  expect(signsOf(later, now, print(later, now))[0]!.old).toBe(true);
  // The balances and causes stay the same here, and still it is not what was signed.
  const l = a.ledgers[0]!, renamed = { ...a, ledgers: [{ ...l, rows: l.rows.map((x, i) => (i === 3 ? { ...x, description: `${x.description} again` } : x)) }] }, again = checkJob({ ...j, accounts: [renamed] })[0]!.result!;
  for (const [x, y] of [[renamed, again], [writeNote(a, r.causes[0]!, "Asked"), r]] as const) expect(signsOf(x, y, print(x, y))[0]!.old).toBe(true);
  expect(signsOf(sign(a, r, "prepared", "", "2026-12-04", ""), r, "")).toEqual([]);
});

test("names a person calls one payee are matched as one, for every month", () => {
  const a = sampleJob().accounts[0]!, l = a.ledgers[0]!, rows = l.rows.map((x) => (x.description === "Vodafone" ? { ...x, description: "Mobile phones" } : x)), other = { ...a, ledgers: [{ ...l, rows }] };
  const loose = (x: typeof a) => checkJob({ ...sampleJob(), accounts: [x] })[0]!.result!.loose.length;
  expect([loose(other), loose(sameNames(other, "VODAFONE LTD DD", "Mobile phones"))]).toEqual([1, 0]);
});

test("a file without balances can be turned round, and a note is kept with its cause", () => {
  const a = sampleJob().accounts[0]!, s = a.statements[0]!, bare = { ...a, statements: [{ ...s, opening: null, closing: null, rows: s.rows.map((r) => ({ ...r, balance: null })) }] };
  expect(swapStatement(bare, 0).statements[0]!.rows[0]!.amount).toBe(-s.rows[0]!.amount);
  const c = first(sampleJob()).result!.causes[0]!, noted = writeNote(a, c, " paid\ntwice ");
  expect([noteOf(noted, c), noteOf(noted, { ...c, id: `late: ${c.line}`, kind: "late" }), noteOf({ ...a, notes: { [c.id]: "older" } }, c), writeNote(noted, c, " ").notes]).toEqual(["paid twice", "paid twice", "older", {}]);
});

test("each month of a long statement can be checked by itself", () => {
  const { statements: [nov] } = sampleAccount(), a = addStatement({ ...sampleJob().accounts[0]!, ledgers: [right(nov!, december())] }, december());
  const months = monthsOf(a);
  expect(months.map((m) => m.month)).toEqual(["2026-11", "2026-12"]);
  for (const m of months) { const r = checkJob({ ...sampleJob(), accounts: [setSettings(a, m.settings)] })[0]!.result!; expect([r.proven, r.bank.every((x) => x.date.startsWith(m.month))]).toEqual([true, true]); }
});

test("the board, a month and the page agree about entries in the wrong account", () => {
  const { statements: [s], ledger: l } = sampleAccount(), fuel = { date: "2026-11-27", description: "Fuel card", amount: -7700, balance: null };
  const books = right(s!), one = { ...sampleJob().accounts[0]!, name: "Current", ledgers: [{ ...books, closing: books.closing! - 7700, rows: [...books.rows, fuel] }] };
  const other = { ...s!, account: null, opening: 0, closing: -7700, rows: [{ ...fuel, description: "FUEL CARD", balance: -7700 }] }, two = { ...one, id: 2, name: "Card", statements: [other], ledgers: [{ ...l, opening: 0, closing: 0, rows: [] }] };
  const j = { ...sampleJob(), accounts: [one, two] };
  expect(checkJob(j).map((c) => [c.result!.proven, c.result!.causes.find((c2) => c2.kind === "account")?.other])).toEqual([[false, "Card"], [false, "Current"]]);
  expect([0, 1].map((i) => monthStates(j, i).at(-1)!.state)).toEqual(["To fix", "To fix"]);
  // Taken back in the books of one account, while the bank of the other had both.
  const back = { ...fuel, date: "2026-11-29", amount: 7700 }, k = { ...j, accounts: [{ ...one, ledgers: [{ ...books, rows: [...books.rows, fuel, back] }] }, { ...two, statements: [{ ...other, closing: 0, rows: [...other.rows, { ...back, balance: 0 }] }] }] };
  expect(checkJob(k).map((c) => [c.result!.proven, c.result!.voided.length, c.result!.causes.map((x) => x.kind)])).toEqual([[false, 0, ["account", "account"]], [false, 0, ["account", "account"]]]);
});

test("the last day a person gave the statement stays while other months are looked at", () => {
  const a = sampleJob().accounts[0]!, s = a.statements[0]!, cut = s.rows.filter((r) => r.date < "2026-11-28"), short = { ...a, statements: [{ ...s, period: undefined, closing: cut.at(-1)!.balance, rows: cut }] } as Account;
  const chosen = setSettings(short, { to: "2026-11-30", booksClosing: 5 }), j = { ...sampleJob(), accounts: [setSettings(chosen, { to: "2026-11-20" })] };
  expect([wholeOf(j.accounts[0]!).to, monthStates(j, 0)[0]!.settings.to]).toEqual(["2026-11-30", "2026-11-30"]);
  expect(setSettings(j.accounts[0]!, wholeOf(j.accounts[0]!)).settings.booksClosing).toBe(5);
  expect(wholeOf(clearEnd(chosen)).to).toBeUndefined();
});

test("an earlier statement leaves alone what was typed for the last day", () => {
  const { statements: [s] } = sampleAccount(), a = { ...sampleJob().accounts[0]!, settings: { booksClosing: 5, waiting: ["x"] }, kept: { "": { booksClosing: 5 } } };
  const rows = [{ date: "2020-01-02", description: "OLD", amount: 100, balance: null }], early: Statement = { file: "old.pdf", account: s!.account, opening: 0, closing: 100, rows, check: checkBalances(rows, 0, 100) };
  const more = addStatement(a, early);
  expect([more.settings, more.kept]).toEqual([a.settings, a.kept]);
  // The earlier one stands first now.
  expect(removeStatement(more, 0).settings).toEqual(a.settings);
  expect(removeStatement(more, 1).settings).toEqual({});
});

test("a note on the difference at the start stays with its month", () => {
  const cause = (from: string) => ({ id: "opening", line: `opening ${from}`, kind: "opening" as const, effect: 1000, bank: [], books: [] });
  const a = writeNote(sampleJob().accounts[0]!, cause("2026-11-01"), "The bill of October");
  expect([noteOf(a, cause("2026-11-01")), noteOf(a, cause("2026-12-01"))]).toEqual(["The bill of October", ""]);
});

test("the same payments with balances take the place of those without", () => {
  const { statements: [s] } = sampleAccount(), bare: Statement = { ...s!, file: "bare.csv", opening: null, closing: null, rows: s!.rows.map((r) => ({ ...r, balance: null })), check: checkBalances(s!.rows.map((r) => ({ ...r, balance: null })), null, null) };
  const a = addStatement({ ...sampleJob().accounts[0]!, statements: [bare], fixed: ["x"] }, s!);
  expect([a.statements.map((x) => x.file), a.fixed]).toEqual([[s!.file], ["x"]]);
});

test("the list of what was put right survives a wrong export and a removal in between", () => {
  const { ledger, statements } = sampleAccount(), right = { ...ledger, file: "right.csv", rows: statements[0]!.rows.map((x) => ({ ...x, balance: null })), closing: statements[0]!.closing };
  const other = { ...ledger, file: "other.csv", rows: ledger.rows.map((r) => ({ ...r, amount: r.amount + 777 })) }, a = sampleJob().accounts[0]!;
  const done = (x: typeof a) => { const j = { ...sampleJob(), accounts: [x] }, c = checkJob(j)[0]!, p = corrections(c.account, c.result!); return p && p !== "other" ? p.done.length : p; };
  expect(done(setLedgers(a, [right]))).toBe(4);
  const wrong = setLedgers(setLedgers(a, [right]), [other]);
  expect(done(wrong)).toBe(null);
  expect(done(setLedgers(wrong, [right]))).toBe(4);
  expect(done(setLedgers(removeLedgers(a), [right]))).toBe(4);
  // The wrong file came first: the first right one counts.
  expect(done(setLedgers(setLedgers(setLedgers(a, [other]), [ledger]), [right]))).toBe(4);
});

test("statements stand in the order of their days, and an export of the books among them is named", () => {
  const row = (date: string, amount: number, balance: number) => ({ date, description: "OAK", amount, balance });
  const s = (file: string, month: string, open: number): Statement => { const rows = [row(`${month}-02`, 500, open + 500), row(`${month}-20`, -200, open + 300)]; return { file, account: null, opening: open, closing: open + 300, rows, check: checkBalances(rows, open, open + 300) }; };
  const a = addStatement(addStatement({ ...sampleJob().accounts[0]!, statements: [] }, s("b.csv", "2026-02", 1300)), s("a.csv", "2026-01", 1000));
  expect(a.statements.map((x) => x.file)).toEqual(["a.csv", "b.csv"]);
  const rows = [row("2026-01-02", -500, 1500), row("2026-01-10", 200, 1300), row("2026-01-20", -400, 1700)];
  expect(joinStatements([{ file: "books.csv", account: null, opening: null, closing: null, rows, check: { ...checkBalances(rows, null, null), status: "mismatch" } }]).doubts.join()).toMatch(/export of your books/);
});

test("a note or a mark does not match everything again", () => {
  const a = sampleJob().accounts[0]!, of = (x: typeof a) => checkJob({ ...sampleJob(), accounts: [x] })[0]!.result;
  expect(of(toggleFixed(a, "x"))).toBe(of(a));
  expect(of(setSettings(a, { near: 3 }))).not.toBe(of(a));
});
