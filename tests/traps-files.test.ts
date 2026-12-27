import { expect, test } from "vitest";
import { parseCsv } from "../src/core/csv";
import { accountOf } from "../src/core/match";
import { findRepeats } from "../src/core/overlap";
import type { Statement } from "../src/core/types";

const from = (digits: string | null, ...rows: [string, string, number, number?][]): Statement =>
  ({ file: "a.csv", ...accountOf(digits), opening: null, closing: null, rows: rows.map(([date, description, amount, balance]) => ({ date, description, amount, balance: balance ?? null })), check: { status: "unchecked", breaks: [] } });

const csv = (...lines: string[]) => parseCsv(lines.join("\n"), "x.csv");

test("a card file with an empty balance column is still seen as a card file", () => {
  const s = csv("Date,Type,Description,Value,Balance", "01/05/2026,P,SHOP,5.00,", "02/05/2026,P,PAYMENT RECEIVED - THANK YOU,-5.00,", "03/05/2026,P,LAPTOP,700.00,");
  expect(s.rows.map((r) => r.amount)).toEqual([-500, 500, -70000]);
});

test("declined payments are left out whatever the column is called", () =>
  expect(csv("Date,Description,Status,Amount", "01/05/2026,CAFE,Completed,-3.00", "02/05/2026,SHOP,Declined,-50.00").rows).toHaveLength(1));

test("a line without an amount is refused when its balance moved, and skipped when it did not", () => {
  const head = "Date,Description,Money Out,Money In,Balance";
  expect(() => csv(head, "01/05/2026,OAK,,100.00,100.00", "02/05/2026,SHOP,,,95.00")).toThrow(/could not be read/);
  for (const lines of [["01/05/2026,BALANCE BROUGHT FORWARD,,,50.00", "02/05/2026,OAK,,100.00,150.00", "03/05/2026,BALANCE CARRIED FORWARD,,,150.00"]])
    for (const order of [lines, [...lines].reverse()]) expect(csv(head, ...order).rows).toHaveLength(1);
});

test("two files of one account that print a day in another order are counted once", () => {
  const a = from("11111111", ["2026-05-01", "S", 100, 10000], ["2026-05-02", "A", -1000, 9000], ["2026-05-02", "B", -2000, 7000], ["2026-05-03", "E", 100, 7100]);
  const b = from("11111111", ["2026-05-01", "S", 100, 10000], ["2026-05-02", "B", -2000, 8000], ["2026-05-02", "A", -1000, 7000], ["2026-05-03", "E", 100, 7100]);
  expect(findRepeats([a, b]).found).toHaveLength(4);
});

test("an end day printed in another order is counted once when both files start or end on the same balance", () => {
  const a = { ...from("11111111", ["2026-06-01", "OAK", 10000, 110000], ["2026-06-01", "SHOP", -3000, 107000], ["2026-06-10", "X", -1000, 106000]), opening: 100000, closing: 106000 };
  const b = { ...from("11111111", ["2026-06-01", "SHOP", -3000, 97000], ["2026-06-01", "OAK", 10000, 107000], ["2026-06-10", "X", -1000, 106000]), opening: 100000, closing: 106000 };
  expect(findRepeats([a, b]).found).toHaveLength(3);
  // The next statement can start on the same day with the same amounts. Those are new payments.
  const next = { ...from("11111111", ["2026-06-10", "X", -1000, 105000], ["2026-06-20", "Y", -500, 104500]), opening: 106000, closing: 104500 };
  expect(findRepeats([a, next]).found).toHaveLength(0);
});

test("an empty line of another currency or account does not refuse the file", () => {
  expect(csv("Date,Description,Amount,Currency,Balance", "01/05/2026,A,-5.00,GBP,95.00", "02/05/2026,B,0.00,EUR,40.00", "03/05/2026,C,-5.00,GBP,90.00").check.status).toBe("matched");
  expect(csv("Date,Description,Value,Balance,Account Number", "01/05/2026,A,-5.00,95.00,11115678", "02/05/2026,INTEREST,0.00,500.00,22224321", "03/05/2026,C,-5.00,90.00,11115678").rows).toHaveLength(2);
});

test("a day that ends one file and starts the next is counted once, also without an account number", () => {
  const a = from(null, ["2026-04-10", "A", 40000, 40000], ["2026-06-30", "OAK", 200000, 240000]), b = from(null, ["2026-06-30", "OAK", 200000, 240000], ["2026-07-05", "B", -1000, 239000]);
  expect(findRepeats([a, b]).found).toEqual([{ statement: 1, row: 0 }]);
  const bare = (s: Statement): Statement => ({ ...s, rows: s.rows.map((r) => ({ ...r, balance: null })) });
  expect(findRepeats([bare(a), bare(b)]).maybe).toHaveLength(1);
});

test("two files without an account number that print days in another order never count twice in silence", () => {
  const rows = (swap: boolean): Statement => {
    const pair = (day: string, x: [string, number], y: [string, number], start: number) => {
      const [p, q] = swap ? [y, x] : [x, y];
      return [[day, p[0], p[1], start + p[1]], [day, q[0], q[1], start + p[1] + q[1]]] as [string, string, number, number][];
    };
    return { ...from(null, ...pair("2026-05-05", ["OAK", 100000], ["SHOP", -3000], 0), ...pair("2026-05-20", ["ELM", 50000], ["CAFE", -700], 97000)), opening: 0, closing: 146300 };
  };
  const { found, maybe } = findRepeats([rows(false), rows(true)]);
  expect(found.length + maybe.reduce((n, m) => n + m.rows, 0)).toBe(4);
});
