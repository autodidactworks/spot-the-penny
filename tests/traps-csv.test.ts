import { expect, test } from "vitest";
import { parseCsv } from "../src/core/csv";
import { dateAtStart, resolveYear } from "../src/core/dates";
import { accountOf } from "../src/core/match";
import { typedPounds } from "../src/core/money";


test("a stray quotation mark in a CSV never hides payments", () => {
  const csv = 'Date,Description,Amount,Balance\n01/05/2026,5" PIPE FITTINGS,-10.00,90.00\n02/05/2026,OAK LTD,5000.00,5090.00\n03/05/2026,SHOP,-1.00,5089.00\n';
  expect(parseCsv(csv, "a.csv").rows.map((r) => r.amount)).toEqual([-1000, 500000, -100]);
  expect(() => parseCsv('Date,Description,Amount\n01/05/2026,"PIPE,-10.00\n02/05/2026,OAK,5.00\n', "a.csv")).toThrow(/never closed/);
  expect(() => parseCsv("Date,Description,Amount\n01/05/2026,PIPE\n02/05/2026,OAK,5.00\n", "a.csv")).toThrow(/could not be read/);
  expect(() => parseCsv("Date,Description,Amount\n01/05/2026,PIPE,€12.00\n", "a.csv")).toThrow(/could not be read/);
});

test("29 February is only given a year that has one", () => {
  expect(resolveYear(dateAtStart("29 Feb")!, ["2025-01-14"])).toBe("2024-02-29");
  expect(resolveYear(dateAtStart("29 Feb")!, ["2027-01-14"])).toBeNull();
});

test("typed amounts are read as pounds or refused", () => {
  expect(["12", "12.5", "£1,250.00", "0.07"].map(typedPounds)).toEqual([1200, 1250, 125000, 7]);
  for (const text of ["", "0", "-5", "12.345", "1,25", "ten", "1e3"]) expect(typedPounds(text), text).toBeNull();
});

test("what is kept about an account fits about a hundred account numbers, so it does not give the number away", () => {
  const kept = JSON.stringify(accountOf("12345678"));
  let same = 0;
  for (let k = 0; k < 10000; k++) if (JSON.stringify(accountOf(`${String(k).padStart(4, "0")}5678`)) === kept) same++;
  expect(same).toBeGreaterThan(100);
});

test("a decimal comma with one figure or a space for the thousands is read, and 1.234 by itself is refused", () => {
  const amounts = (...lines: string[]) => parseCsv(["Date;Description;Amount", ...lines].join("\n"), "a.csv").rows.map((r) => r.amount);
  expect(amounts("02/11/2026;Oak;45,25", "03/11/2026;Pine;-12,5")).toEqual([4525, -1250]);
  expect(amounts("02/11/2026;Oak;45,25", "03/11/2026;Pine;-1 200,00")).toEqual([4525, -120000]);
  expect(() => amounts("02/11/2026;Oak;1.234", "03/11/2026;Pine;-12")).toThrow(/could not be read/);
  expect(() => parseCsv("Date,Description,Amount,Ccy\n02/11/2026,Oak,5.00,EUR\n", "a.csv")).toThrow(/not in pounds/);
});

test("two invoice numbers with a comma are no amount, and the amount in pounds is taken", () => {
  const rows = (...lines: string[]) => parseCsv(lines.join("\n"), "a.csv").rows.map((r) => r.amount);
  expect(rows("Date,Description,Reference,Amount", '02/11/2026,Oak,"12,13",45.25', '03/11/2026,Pine,"7,8",-1.50')).toEqual([4525, -150]);
  expect(rows("Date,Description,Transaction Currency,Transaction Amount,Account Currency,Amount", "02/11/2026,Oak,EUR,20.00,gbp,17.10")).toEqual([1710]);
});
