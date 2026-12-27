import { strFromU8, unzipSync } from "fflate";
import { expect, test } from "vitest";
import { splitCsv } from "../src/core/csv";
import { checkJob, sampleJobs, writeNote } from "../src/core/job";
import { proofOf } from "../src/core/proof";
import { correctionsCsv, everyLine, missingCsv, search, template, workbookOf } from "../src/core/report";
import { readXlsx } from "../src/core/xlsx";

const [c] = checkJob(sampleJobs()[0]!), r = c!.result!;

test("every line of both sides is listed once, with a reason", () => {
  for (const j of sampleJobs()) for (const { result } of checkJob(j)) {
    const list = everyLine(result!), bank = list.flatMap((e) => e.bank), books = list.flatMap((e) => e.books);
    expect(bank).toHaveLength(result!.bank.length); expect(new Set(bank)).toEqual(new Set(result!.bank));
    expect(books).toHaveLength(result!.books.length); expect(new Set(books)).toEqual(new Set(result!.books));
    expect(list.every((e) => e.why)).toBe(true);
  }
});

test("the list can be searched by name, date and amount", () => {
  const all = everyLine(r), names = (w: string) => search(all, w, "").map((e) => (e.bank[0] ?? e.books[0])!.description);
  expect(names("british")).toEqual(["BRITISH GAS DD"]);
  expect(names("£186.40")).toEqual(["BRITISH GAS DD"]);
  expect(names("shell 11 nov")).toEqual(["SHELL WETHERBY"]);
  expect(names("−£186.40")).toEqual(["BRITISH GAS DD"]);
  expect(search(all, "", "To fix")).toHaveLength(4);
});

test("the workbook opens again with the same figures", () => {
  const account = writeNote(c!.account, r.causes[0]!, "=HYPERLINK(1)"), proof = proofOf({ client: "Harlow & Sons <Ltd>", name: c!.name, account, result: r, today: "2026-12-04" });
  const [summary, fix, lines, history] = readXlsx(workbookOf({ proof, result: r, account, log: [{ at: "2026-12-04T10:00:00.000Z", what: "Marked as fixed" }] }));
  expect(summary![0]![0]).toBe("Harlow & Sons <Ltd>: the books do not match the bank yet");
  expect(fix!.slice(1, r.causes.length + 1).reduce((n, x) => n + Math.round(Number(x[2]) * 100), 0)).toBe(-r.difference!);
  expect(fix!.some((x) => x[9] === "=HYPERLINK(1)")).toBe(true); // text, not a formula
  expect(lines!.length - 1).toBe(everyLine(r).length);
  expect(lines!.slice(1).reduce((n, x) => n + Math.round(Number(x[4] || 0) * 100), 0)).toBe(r.bank.reduce((n, x) => n + x.amount, 0));
  // The sums are formulas, with their present value beside them.
  const pages = Object.values(unzipSync(workbookOf({ proof, result: r, account, log: [] }))).map((b) => strFromU8(b)).join("");
  expect(pages).toContain("<f>SUM(B5:B9)</f><v>8214.36</v>"); expect(pages).toContain("<f>SUM(C2:C5)</f><v>-412.60</v>");
  expect(history![1]).toEqual(["2026-12-04 10:00", "Marked as fixed"]);
});

test("the corrections and the missing lines are plain CSV that runs nothing", () => {
  const evil = { ...r, causes: r.causes.map((x) => (x.kind === "missing" ? { ...x, bank: [{ ...x.bank[0]!, description: "=cmd|' /C calc'!A0" }] } : x)) };
  const rows = splitCsv(correctionsCsv(evil, c!.account).slice(1));
  expect(rows).toHaveLength(5);
  expect(rows.slice(1).reduce((n, x) => n + Math.round(Number(x[7]) * 100), 0)).toBe(-r.difference!);
  expect(rows.slice(1).every((x) => !x[1]!.startsWith("="))).toBe(true);
  expect(splitCsv(missingCsv(r))).toEqual([["Date", "Description", "Amount"], ["14/11/2026", "BRITISH GAS DD", "-186.40"], ["26/11/2026", "TOOLSTATION REFUND", "92.80"]]);
});

test("the blank template has its sums", () => {
  const [first, ...lists] = readXlsx(template());
  expect(first!.some((x) => x[0]!.startsWith("Difference"))).toBe(true);
  expect(lists).toHaveLength(3);
});
