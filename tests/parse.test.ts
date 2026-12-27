import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { readPdf, type PdfLib } from "../src/core/pdf";
import { parseStatement } from "../src/core/parse";
import { decodeText, parseCsv } from "../src/core/csv";

const lib = pdfjs as unknown as PdfLib;
const load = async (name: string) =>
  parseStatement(await readPdf(lib, new Uint8Array(readFileSync(`samples/${name}.pdf`))), `${name}.pdf`);
const expected = JSON.parse(readFileSync("samples/expected.json", "utf8"));

describe("bank layouts", () => {
  for (const name of Object.keys(expected)) {
    test(`${name}: every row and both balances match`, async () => {
      const s = await load(name);
      expect(s.rows.map((r) => ({ date: r.date, amount: r.amount }))).toEqual(expected[name].rows);
      expect(s.opening).toBe(expected[name].opening);
      expect(s.closing).toBe(expected[name].closing);
      expect(s.check.status).toBe("matched");
    });
  }

  test("two-line payees are joined to the right payment", async () => {
    const s = await load("grouped-days");
    expect(s.rows[0]!.description).toBe("CR STUDIO NORTH LTD INV 0041");
    expect(s.rows[1]!.description).toBe("VIS SCREWFIX DIRECT LEEDS");
    expect(s.rows.at(-1)!.description).toBe("DR ACCOUNT FEE");
  });

  test("notes printed under the amount stay with that payment", async () => {
    const s = await load("newest-first");
    expect(s.rows[0]!.description).toBe("Studio North Ltd INV 0044");
    expect(s.rows[6]!.description).toBe("Transfer to savings pot");
  });

  test("the account is recognised without keeping the full number", async () => {
    const s = await load("grouped-days");
    expect(s.account).toBe("ending 5678");
    expect(JSON.stringify(s)).not.toContain("12345678");
  });
});

describe("problems are reported, never hidden", () => {
  test("a missing row fails the check and says where and by how much", async () => {
    const s = await load("missing-row");
    expect(s.check.status).toBe("mismatch");
    expect(s.check.breaks).toEqual([{ row: 1, difference: -5000 }]);
  });
  test("a scan is refused with a reason", async () => {
    await expect(load("scan")).rejects.toThrow(/scan/i);
  });
});

describe("bank CSV files", () => {
  test("signed amounts with a balance", () => {
    const s = parseCsv('Date,Description,Amount,Balance\n06/04/2026,"Ryman, Leeds",-12.50,87.50\n07/04/2026,Client,100.00,187.50\n', "a.csv");
    expect(s.rows.map((r) => [r.date, r.description, r.amount])).toEqual([
      ["2026-04-06", "Ryman, Leeds", -1250],
      ["2026-04-07", "Client", 10000],
    ]);
    expect(s.check.status).toBe("matched");
  });
  test("separate in and out columns, no balance: says it could not check", () => {
    const s = parseCsv("Transaction Date,Transaction Description,Debit Amount,Credit Amount\n2026-05-01,Shop,3.20,\n2026-05-02,Client,,50\n", "b.csv");
    expect(s.rows.map((r) => r.amount)).toEqual([-320, 5000]);
    expect(s.check.status).toBe("unchecked");
  });
  const amounts = (s: { rows: { date: string; amount: number }[] }) => s.rows.map((r) => [r.date, r.amount]);
  test("HSBC: no headings, and thousands commas that split the amount", () => {
    const s = parseCsv('11/10/2026,"DD  OAK ENERGY",-60.00\n12/10/2026,"CR  HILL LTD",1,200.00\n', "h.csv");
    expect(amounts(s)).toEqual([["2026-10-11", -6000], ["2026-10-12", 120000]]);
  });
  test("Nationwide: lines above the table, and a pound sign in the old Windows encoding", () => {
    const text = 'Account Name:,FlexAccount ****1234\nAccount Balance:,£75.00\n\n"Date","Transaction type","Description","Paid out","Paid in","Balance"\n"02 Oct 2026","Visa","OAK","£25.00","","£1,000.00"\n"04 Oct 2026","Credit","HILL","","£259.56","£1,259.56"\n';
    const s = parseCsv(decodeText(Uint8Array.from([...text].map((c) => c.charCodeAt(0)))), "n.csv");
    expect(amounts(s)).toEqual([["2026-10-02", -2500], ["2026-10-04", 25956]]);
    expect([s.check.status, s.account]).toEqual(["matched", "ending 1234"]);
  });
  test("Santander: a text file of labelled lines", () => {
    const s = parseCsv("From: 01/10/2026 to 31/10/2026\n\nAccount: XXXX XXXX XXXX 4321\n\nDate: 03/10/2026\nDescription: CARD PAYMENT TO OAK, LEEDS\nAmount: -23.18 GBP\nBalance: 976.82 GBP\n\nDate: 02/10/2026\nDescription: HILL LTD\nAmount: 100.00 GBP\nBalance: 1,000.00 GBP\n", "s.txt");
    expect(amounts(s)).toEqual([["2026-10-02", 10000], ["2026-10-03", -2318]]);
    expect([s.check.status, s.account]).toEqual(["matched", "ending 4321"]);
  });
  test("Revolut: fees come off, payments still waiting and other currencies are left out", () => {
    const s = parseCsv("Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance\nCARD,Current,2026-10-01 10:22:11,2026-10-02 08:00:01,Oak,-15.99,0.00,GBP,COMPLETED,84.01\nCARD,Current,2026-10-04 19:00:00,,Hill,-22.50,0.00,GBP,PENDING,\nCARD,Current,2026-10-04 19:00:00,2026-10-04 19:00:00,Cafe,-3.00,0.00,EUR,COMPLETED,9.00\nEXCHANGE,Current,2026-10-05 12:00:00,2026-10-05 12:00:01,To EUR,-50.00,0.25,GBP,COMPLETED,33.76\n", "r.csv");
    expect(amounts(s)).toEqual([["2026-10-02", -1599], ["2026-10-05", -5025]]);
    expect(s.check.status).toBe("matched");
    expect(s.notes!.join()).toMatch(/currency/);
  });
  test("a card file with spending as plain numbers is turned the right way round", () => {
    const s = parseCsv("Date,Description,Amount\n14/10/2026,OAK AIR,245.00\n15/10/2026,PAYMENT RECEIVED - THANK YOU,-500.00\n", "x.csv");
    expect(s.rows.map((r) => r.amount)).toEqual([-24500, 50000]);
  });
  test("a direct debit going out of a bank account does not turn the file round", () => {
    const s = parseCsv("Date,Description,Amount\n14/10/2026,HILL LTD,245.00\n15/10/2026,DIRECT DEBIT PAYMENT TO OAK,-50.00\n", "x.csv");
    expect(s.rows.map((r) => r.amount)).toEqual([24500, -5000]);
  });
  test("American dates are refused, not half read", () => {
    expect(() => parseCsv("Date,Payee,Amount\n10/14/2026,A,-9.99\n10/02/2026,B,-1.00\n", "u.csv")).toThrow(/day, month, year/);
  });
  test("a file with no usable columns is refused", () => {
    expect(() => parseCsv("name,colour\nx,y\n", "c.csv")).toThrow(/column/i);
  });
});
