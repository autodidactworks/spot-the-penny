import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { joinStatements } from "../src/core/bank";
import { parseCsv, splitCsv } from "../src/core/csv";
import { parseLedger } from "../src/core/ledger";
import { reconcile, type Kind } from "../src/core/reconcile";

/** 24 invented months of a small business, five mistakes planted in each. Everything is in pence. */
interface Month { month: number; planted: [Kind, number][]; bankClosing: number; booksClosing: number; bank: string[]; books: string[] }
const months = JSON.parse(readFileSync(new URL("fixtures/planted.json", import.meta.url), "utf8")) as Month[];
/** The statement reader takes dates the way UK banks print them. */
const ukDates = (lines: string[]) => lines.map((l) => l.replace(/^(\d{4})-(\d\d)-(\d\d)/, "$3/$2/$1")).join("\n");
const sorted = (list: [string, number][]) => list.map(([kind, effect]) => `${kind} ${effect}`).sort();

test.each(months)("month $month: exactly the planted mistakes are named", ({ planted, bank, books, bankClosing, booksClosing }) => {
  const result = reconcile(joinStatements([parseCsv(ukDates(bank), "bank.csv")]), parseLedger(splitCsv(books.join("\n")), "books.csv")[0]!, { from: "2026-10-01", to: "2026-10-31", bankClosing, booksClosing });
  expect(sorted(result.causes.filter((c) => c.kind !== "opening").map((c) => [c.kind, c.effect]))).toEqual(sorted(planted));
});
