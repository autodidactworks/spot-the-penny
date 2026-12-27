import { expect, test } from "vitest";
import { logged, linesIn } from "../src/core/history";
import { changeAccount, checkJob, newJob, sampleJob, sampleJobs, setLedgers, setSettings, toggleFixed, writeNote, type Job } from "../src/core/job";
import { addClient, board, changeClient, newPractice, openBackup, readBackup, removeClient, wouldReplace, writeBackup } from "../src/core/practice";

const own = (id: string, client = "Harlow"): Job => { const { sample: _, ...j } = sampleJob(); return { ...j, id, client }; };

test("clients are kept apart, and there is always one", () => {
  let p = addClient(newPractice("a"), "b", "Second");
  p = changeClient(p, "b", (j) => ({ ...j, client: "Renamed" }));
  expect(p.clients.map((c) => [c.id, c.client])).toEqual([["a", ""], ["b", "Renamed"]]);
  expect(() => changeClient(p, "gone", (j) => j)).toThrow(/was deleted/);
  expect(removeClient(removeClient(p, "a", "x"), "b", "c").clients.map((c) => c.id)).toEqual(["c"]);
});

test("a backup of one client or all comes back the same, and anything else is refused", () => {
  const p = { version: 1 as const, clients: [own("a"), own("b", "Other")] }, text = writeBackup(p);
  expect(readBackup(text)).toEqual(p);
  expect(readBackup(writeBackup(p, "b")).clients.map((c) => c.id)).toEqual(["b"]);
  const bad = (f: (x: any, j: any) => void) => { const x = JSON.parse(text); f(x, x.clients[0]); return () => readBackup(JSON.stringify(x)); };
  for (const f of [
    (x: any) => { x.version = 3; }, (x: any) => { x.clients = []; }, (x: any) => { x.clients[1].id = "a"; }, (x: any) => { x.logo = { data: '"><script>', width: 1, height: 1 }; },
    (_: any, j: any) => { j.accounts = []; }, (_: any, j: any) => { j.accounts[0].statements[0].rows[0].amount = 1.5; }, (_: any, j: any) => { j.accounts[0].ledgers[0].rows[0].date = "2026-02-31"; },
    (_: any, j: any) => { j.accounts[0].chosen = 4; }, (_: any, j: any) => { j.nextId = 1; }, (_: any, j: any) => { delete j.accounts[0].settings; }, (_: any, j: any) => { j.log = [1]; }, (_: any, j: any) => { j.accounts[0].signs = { x: { prepared: "me" } }; },
  ]) expect(bad(f)).toThrow(/not a backup/);
  expect(() => readBackup("hello")).toThrow(/not a backup/);
  // A file cannot claim that a statement adds up when it does not.
  const forged = readBackup(JSON.stringify((() => { const x = JSON.parse(text); x.clients[0].accounts[0].statements[0].rows.splice(3, 1); return x; })()));
  expect(checkJob(forged.clients[0]!)[0]!.result!.proven).toBe(false);
});

test("opening a backup adds its clients, and only takes the place of the same one", () => {
  const here = { version: 1 as const, clients: [newJob("empty"), own("a", "Mine now")] }, backup = { version: 1 as const, clients: [own("a", "Mine then"), own("z", "New")] };
  expect(wouldReplace(here, backup).map((c) => c.client)).toEqual(["Mine now"]);
  expect(openBackup(here, backup).clients.map((c) => c.client)).toEqual(["Mine then", "New"]);
  expect(wouldReplace(here, { version: 1, clients: [own("a", "Mine now")] })).toEqual([]);
});

test("the board shows every month of the sample clients as it stands", () => {
  const rows = board({ version: 1, clients: sampleJobs() });
  expect(rows.map((r) => [r.client, r.open])).toEqual([["Harlow Joinery", 1], ["Nettle and Rye Cafe", 3], ["Lantern Studio", 0]]);
  expect(rows[1]!.accounts[0]!.months.map((m) => [m.state, m.causes])).toEqual([["Proven", 0], ["Proven", 0], ["To fix", 1], ["To fix", 1]]);
  expect(rows[1]!.accounts[1]!.months.at(-1)!.causes).toBe(1);
  // The whole time together tells the same story as its months.
  for (const j of sampleJobs()) for (const c of checkJob(j)) expect(c.result!.causes.filter((x) => x.kind !== "late")).toHaveLength(board({ version: 1, clients: [j] })[0]!.accounts.find((a) => a.name === c.name)!.months.reduce((n, m) => n + m.causes, 0));
});

test("the history says what was done in words, and nothing when nothing was", () => {
  const j = own("a"), r = checkJob(j)[0]!.result!, at = "2026-12-04T10:00:00.000Z", gas = r.causes.find((c) => c.bank[0]?.description === "BRITISH GAS DD")!;
  const step = (was: Job, f: (a: Job["accounts"][0]) => Job["accounts"][0]) => logged(was, changeAccount(was, 1, f), at);
  let now = step(j, (a) => toggleFixed(a, gas.id));
  now = step(now, (a) => writeNote(a, gas, "Bill asked for"));
  now = step(now, (a) => setSettings(a, { booksClosing: 5000 }));
  now = step(now, (a) => setSettings(a, { from: "2026-11-02" })); // which days are on screen is not a decision
  now = step(now, (a) => setLedgers(a, [{ ...a.ledgers[0]!, file: "new.csv", rows: a.ledgers[0]!.rows.slice(1) }]));
  expect(now.log!.map((e) => e.what)).toEqual([
    "Marked as fixed: BRITISH GAS DD −£186.40 of 14 November 2026 (bank)", "Note on BRITISH GAS DD −£186.40 of 14 November 2026 (bank): Bill asked for", "Typed £50.00 as the balance in the software", "Replaced the export of the books with new.csv, 26 entries",
  ]);
  expect(logged(now, now, at)).toBe(now);
  expect(linesIn("amount: bank|2026-11-19|-5490|A + B|1 + books|2026-11-19|-4590|C|2")).toEqual(["A + B −£54.90 of 19 November 2026 (bank)", "C −£45.90 of 19 November 2026 (books)"]);
});
