import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { expect, test } from "vitest";
import { checkJob, sampleJob, sign, writeNote } from "../src/core/job";
import { readPdf, type PdfLib } from "../src/core/pdf";
import { writePdf } from "../src/core/pdf-write";
import { proofOf, type Proof } from "../src/core/proof";

// One grey dot, as a JPEG.
const LOGO = { data: "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=", width: 200, height: 80 };
const read = async (p: Proof) => (await readPdf(pdfjs as unknown as PdfLib, writePdf(p))).map((page) => page.map((w) => w.text).join(" "));

test("the PDF holds every line and figure of the proof on screen", async () => {
  const j = sampleJob(), [c] = checkJob(j), p = proofOf({ client: j.client, name: c!.name, account: c!.account, result: c!.result!, today: "2026-12-04" });
  expect(p.title).toBe("Harlow Joinery: the books do not match the bank yet");
  expect(p.lines.at(-1)!.figure).toBe(p.lines[0]!.figure);
  expect(p.small).toContain("Spot the Penny");
  expect(proofOf({ client: j.client, name: c!.name, account: c!.account, result: c!.result!, today: "2026-12-04", logo: LOGO }).small).toBe("Checked on 4 December 2026. This compares the bank statement with the books. It is not an audit.");
  const pages = await read(p), text = pages.join(" ").replace(/\s+/g, " ");
  expect(pages).toHaveLength(1);
  for (const l of p.lines) { expect(text).toContain(l.text); expect(text).toContain(l.figure.replace("−", "–")); }
  for (const n of [p.title, p.over, ...p.notes, p.small]) expect(text).toContain(n);
});

test("long lists run over several pages, and odd characters never break the file", async () => {
  const p: Proof = { over: "Café (Ltd) \\ Źródło 店", title: "T".repeat(90), lines: Array.from({ length: 90 }, (_, i) => ({ text: `Line ${i} ${"word ".repeat(20)}`, figure: "£1.00", pence: 100 })), notes: ["x".repeat(300)], signs: [], small: "end", print: "" };
  const pages = await read(p);
  expect(pages.length).toBeGreaterThan(3);
  expect(pages[0]).toContain("Café (Ltd) \\ Zródlo ?");
  expect(pages.join(" ")).toContain("Line 89");
});

test("a logo and the names of who signed are on the PDF", async () => {
  const j = sampleJob(), [c] = checkJob(j), r = c!.result!, noted = writeNote(c!.account, r.causes[0]!, "Ask for the invoice"), make = (account: typeof noted) => proofOf({ client: j.client, name: c!.name, account, result: r, today: "2026-12-05", logo: LOGO });
  const { print } = make(noted), p = make(sign(sign(noted, r, "prepared", "A Khan", "2026-12-04", print), r, "reviewed", "B Osei", "2026-12-05", print)), text = (await read(p)).join(" ");
  for (const t of ["Prepared by A Khan, 4 December 2026", "Reviewed by B Osei, 5 December 2026", "Note: Ask for the invoice"]) expect(text).toContain(t);
  expect(new TextDecoder("latin1").decode(writePdf(p))).toContain("/Subtype /Image /Width 200 /Height 80");
});
