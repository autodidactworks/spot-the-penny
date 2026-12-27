import { describe, expect, test } from "vitest";
import { parseCsv } from "../src/core/csv";
import { parseStatement } from "../src/core/parse";
import type { Page } from "../src/core/types";

type Bit = [x: number, text: string, side?: "r"];
const draw = (lines: [number, ...Bit[]][]): Page =>
  lines.flatMap(([y, ...bits]) => bits.map(([x, text, side]) => (side ? { text, x: x - text.length * 4.4, right: x, y } : { text, x, right: x + text.length * 4.4, y })));
const HEAD: [number, ...Bit[]] = [90, [50, "Date"], [110, "Description"], [300, "Money out"], [380, "Money in"], [480, "Balance"]];

describe("PDF traps", () => {
  const CARD: [number, ...Bit[]] = [90, [50, "Date"], [110, "Description"], [420, "Amount"]];
  test("a debit card mentioned in the small print does not make it a credit card", () => {
    const s = parseStatement([draw([[30, [50, "Opening balance"], [200, "£100.00"]], [42, [50, "Closing balance"], [200, "£580.00"]], CARD,
      [102, [50, "01/05/2026"], [110, "HILL LTD"], [450, "500.00", "r"]], [114, [50, "02/05/2026"], [110, "RYMAN"], [450, "-20.00", "r"]], [700, [50, "Your debit card is issued under licence from Mastercard."]]])], "x");
    expect(s.rows.map((r) => r.amount)).toEqual([50000, -2000]);
  });
  test("the payment towards a card's bill shows which way its figures run", () => {
    const s = parseStatement([draw([[30, [50, "Previous balance"], [200, "£100.00"]], [42, [50, "New balance"], [200, "£90.00"]], CARD,
      [102, [50, "01/05/2026"], [110, "PAYMENT THANK YOU"], [450, "-60.00", "r"]], [114, [50, "02/05/2026"], [110, "RYMAN"], [450, "50.00", "r"]]])], "x");
    expect(s.rows.map((r) => r.amount)).toEqual([6000, -5000]);
    expect(s.check.status).toBe("matched");
  });
  test.each(["Account Number: 12-34-56 12345678", "Account number 1234 5678", "Account no. 12345678"])("%s", (line) => {
    const s = parseStatement([draw([[30, [50, line]], [42, [50, "4 pages"]], HEAD, [102, [50, "01/05/2026"], [110, "RYMAN"], [340, "20.00", "r"], [515, "80.00", "r"]]])], "x");
    expect(s.account).toBe("ending 5678");
  });
  test("an old date in the small print does not move the payments to another year", () => {
    const s = parseStatement([draw([[30, [50, "Statement date 31 May 2026"]], HEAD, [102, [50, "3 May"], [110, "RYMAN"], [340, "20.00", "r"], [515, "80.00", "r"]], [700, [50, "Our charges changed on 1 January 2024."]]])], "x");
    expect(s.rows[0]!.date).toBe("2026-05-03");
  });
  test("with nothing to say which date is the statement's, the guess is pointed out", () => {
    const s = parseStatement([draw([[30, [50, "31 May 2026"]], HEAD, [102, [50, "3 May"], [110, "RYMAN"], [340, "20.00", "r"], [515, "80.00", "r"]], [700, [50, "Our charges changed on 1 January 2024."]]])], "x");
    expect(s.rows[0]!.date).toBe("2026-05-03");
    expect(s.notes!.join(" ")).toMatch(/2026 was worked out/);
  });
  test("a last page that could not be read is never called matched", () => {
    const s = parseStatement([
      draw([[30, [50, "Closing balance"], [200, "£65.00"]], HEAD, [102, [110, "Opening balance"], [515, "200.00", "r"]], [114, [50, "03/05/2026"], [110, "RYMAN"], [340, "85.00", "r"], [515, "115.00", "r"]], [126, [110, "Balance carried forward"], [515, "115.00", "r"]]]),
      draw([[102, [62, "30/05/2026"], [122, "SHELL"], [352, "50.00", "r"], [527, "65.00", "r"]]]),
    ], "x");
    expect(s.check.status).toBe("mismatch");
    expect(s.notes!.join(" ")).toMatch(/Page 2/);
  });
  test("payments before the first printed balance are not proven", () => {
    const s = parseStatement([draw([[90, [50, "Date"], [110, "Description"], [380, "Amount"], [480, "Balance"]],
      [102, [50, "01/05/2026"], [110, "RYMAN"], [420, "20.00", "r"]], [114, [50, "02/05/2026"], [110, "SCREWFIX"], [420, "30.00", "r"], [515, "150.00", "r"]],
      [126, [50, "03/05/2026"], [110, "ELM"], [420, "10.00", "r"], [515, "140.00", "r"]]])], "x");
    expect(s.check.status).toBe("unchecked");
  });
  test("one stray dated line does not shift every wrapped payee", () => {
    const s = parseStatement([draw([HEAD, [102, [50, "01/05/2026"], [110, "OAK"], [340, "5.00", "r"], [515, "95.00", "r"]], [112, [110, "REF A"]],
      [124, [50, "02/05/2026"], [110, "Interest rate now 2%"]], [136, [50, "03/05/2026"], [110, "ELM"], [340, "5.00", "r"], [515, "90.00", "r"]], [146, [110, "REF B"]]])], "x");
    expect(s.rows.map((r) => r.description)).toEqual(["OAK REF A", "ELM REF B"]);
  });
});

describe("amounts in CSV files", () => {
  const read = (...rows: string[]) => parseCsv(["Date,Description,Amount", ...rows].join("\n"), "x.csv");
  test.each([["−12.50", -1250], ["12.50 DR", -1250], ["12.50-", -1250], ["(12.50)", -1250], ["12.50 CR", 1250], ["£12", 1200]])("%s", (text, want) =>
    expect(read(`01/05/2026,RYMAN,${text}`).rows[0]!.amount).toBe(want));
  test("commas nobody quoted", () => {
    const s = read("01/05/2026,SMITH, JONES & CO,-450.00", "02/05/2026,HILL,1,200.00");
    expect(s.rows.map((r) => [r.description, r.amount])).toEqual([["SMITH, JONES & CO", -45000], ["HILL", 120000]]);
  });
  test("a line that cannot be read stops the file, not just the line", () => {
    expect(() => read("01/05/2026,A,-1.00", "02/05/2026,B,twelve")).toThrow(/nothing was added/);
    expect(() => read("01/05/2026,A,-1.00", ",B,-2.00")).toThrow(/nothing was added/);
  });
  test("a Debit or Credit column gives the direction", () => {
    expect(parseCsv("Date,Type,Description,Amount\n01/05/2026,Debit,RYMAN,24.50\n02/05/2026,Credit,HILL,30.00\n", "x").rows.map((r) => r.amount)).toEqual([-2450, 3000]);
  });
  test("a card file with nothing to give it away is pointed out", () => {
    expect(read("01/05/2026,RYMAN,24.50", "02/05/2026,SHELL,60.00").notes!.join()).toMatch(/Swap in and out/);
  });
});

describe("Revolut files", () => {
  test("a payment still waiting is not dated by its start, and does not hide behind later balances", () => {
    const s = parseCsv("Date started (UTC),Date completed (UTC),Type,State,Description,Payment currency,Amount,Fee,Balance\n2026-10-02,2026-10-02,TOPUP,COMPLETED,HILL,GBP,50.00,0.00,139.75\n2026-10-01,2026-10-01,TRANSFER,COMPLETED,OAK,GBP,-10.00,0.25,89.75\n2026-10-01,,TRANSFER,PENDING,ELM,GBP,-10.00,0.00,\n", "x");
    expect([s.rows.map((r) => r.amount), s.check.status]).toEqual([[-1025, 5000], "matched"]);
  });
  test("declined payments and savings are left out, and it says so", () => {
    const s = parseCsv("Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance\nTRANSFER,Current,2026-10-01,2026-10-01,To pocket,-10.00,0.00,GBP,COMPLETED,90.00\nTRANSFER,Savings,2026-10-01,2026-10-01,To pocket,10.00,0.00,GBP,COMPLETED,10.00\nCARD_PAYMENT,Current,2026-10-02,2026-10-02,Hotel,-70.00,0.00,GBP,DECLINED,\nCARD_PAYMENT,Current,2026-10-03,2026-10-03,Oak,-5.00,0.00,GBP,COMPLETED,85.00\n", "x");
    expect([s.rows.map((r) => r.amount), s.check.status]).toEqual([[-1000, -500], "matched"]);
    expect(s.notes!.join()).toMatch(/declined.*savings/s);
  });
  test("payments before the first balance in a file are not proven", () =>
    expect(parseCsv("Date,Description,Amount,Balance\n01/10/2026,OAK,-10.00,\n02/10/2026,ELM,-5.00,85.00\n03/10/2026,ASH,-5.00,80.00\n", "x").check.status).toBe("unchecked"));
});


test("a mistyped year or a day that does not exist is refused, not guessed", () => {
  for (const date of ["01/05/0202", "31/02/2026", "29/02/2027"])
    expect(() => parseCsv(`Date,Description,Amount\n${date},SHOP,-5.00\n02/05/2026,SHOP,-5.00\n`, "a.csv"), date).toThrow(/could not be read/);
  expect(parseCsv("Date,Description,Amount\n29/02/2028,SHOP,-5.00\n", "a.csv").rows[0]!.date).toBe("2028-02-29");
});
