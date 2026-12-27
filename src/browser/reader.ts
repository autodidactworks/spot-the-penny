import { arrange, NeedsColumns, toCsv, type Choice } from "../core/columns";
import { decodeText, parseCsv } from "../core/csv";
import { EITHER_WAY, parseBankFile } from "../core/formats";
import { parseLedger, parseSheets, tableOf, type Ledger } from "../core/ledger";
import { parseStatement } from "../core/parse";
import { readPdf, type PdfLib } from "../core/pdf";
import type { Row, Statement } from "../core/types";
import { readXlsx } from "../core/xlsx";

const NO_READER = "The PDF reader could not be loaded. Check your connection, reload the page and add the file again. Your saved work is not affected.";

const MB = 1024 * 1024, MOST = 20000;
/** Bigger files would freeze the page. */
const small = (file: File, most: number) => { if (file.size > most * MB) throw new Error(`This file is ${Math.round(file.size / MB)} MB, which is too much to read here. Export a shorter time, such as one year.`); };
const notLong = <T extends { rows: Row[] }>(x: T): T => { if (x.rows.some((r) => Math.abs(r.amount) > 1e13 || Math.abs(r.balance ?? 0) > 1e13)) throw new Error("An amount in this file is too large to be right, so nothing was added."); if (x.rows.length > MOST) throw new Error(`This file has ${x.rows.length.toLocaleString("en-GB")} lines, which is too much to check at once. Export a shorter time, such as one year.`); return x; };

/** Loads pdf.js with its worker. The website and the offline file ship the worker in different ways. */
export type LoadPdf = () => Promise<PdfLib>;

const bytesOf = async (file: File) => { const b = new Uint8Array(await file.arrayBuffer()); if (!b.length) throw new Error("This file is empty. Download it again."); return b; };
const isZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b, isPdf = (b: Uint8Array) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;
const isExcel = (file: File, b: Uint8Array) => /\.xls[xm]?$/i.test(file.name) || isZip(b);

/** The first sheet that reads as a statement. When none does, the longest is shown to the person. */
function sheetStatement(sheets: string[][][], file: string): Statement {
  let first: unknown;
  const good: Statement[] = [];
  for (const t of sheets) try { good.push(parseCsv(toCsv(t), file)); } catch (err) { first ??= err; }
  if (good[0]) return good.length > 1 ? { ...good[0], incomplete: true, notes: [...(good[0].notes ?? []), `${file} has ${good.length} sheets with payments, and only the first was read. Save each as a file of its own and add them all.`] } : good[0];
  if (!(first instanceof NeedsColumns)) throw first;
  throw new NeedsColumns(first.message, [...sheets].sort((a, b) => b.length - a.length)[0]!);
}

export async function readStatement(file: File, loadPdf: LoadPdf, password?: string): Promise<Statement> {
  small(file, 40);
  const data = await bytesOf(file);
  if (isExcel(file, data)) { small(file, 8); return notLong(sheetStatement(readXlsx(data), file.name)); }
  if (!isPdf(data) && !/\.pdf$/i.test(file.name)) {
    if (/^(image|video|audio)\//.test(file.type)) throw new Error("A photo or scan cannot be read. Download the statement from your online banking as PDF or CSV.");
    small(file, 8);
    const text = decodeText(data);
    return notLong(parseBankFile(text, file.name) ?? parseCsv(text, file.name));
  }
  // Changing the address of the reader, which a new release does, also ends up here in a tab that was left open.
  const lib = await loadPdf().catch((cause: unknown) => { throw new Error(NO_READER, { cause }); });
  try {
    return parseStatement(await readPdf(lib, data, password), file.name);
  } catch (cause) {
    if (/worker/i.test((cause as Error).message)) throw new Error(NO_READER, { cause });
    throw cause;
  }
}

const fit = (list: Ledger[]) => list.map(notLong);
export async function readLedger(file: File): Promise<Ledger[]> {
  small(file, 8);
  const data = await bytesOf(file);
  if (isPdf(data) || /\.pdf$/i.test(file.name)) throw new Error("The books have to be an Excel or CSV file. In the export menu of your software, choose Excel or CSV and not PDF.");
  if (isExcel(file, data)) return fit(parseSheets(readXlsx(data), file.name));
  const text = decodeText(data).replace(/^\uFEFF/, ""), s = parseBankFile(text, file.name);
  const books = (x: Statement, account: string | null): Ledger => ({ file: file.name, account, opening: x.opening, closing: x.closing, rows: x.rows, notes: [] });
  // Both ways of reading the dates are offered, and the statement decides which one fits.
  if (s?.notes?.includes(EITHER_WAY)) return fit([books(s, "dates read as day first"), books(parseBankFile(text, file.name, true)!, "dates read as month first")]);
  if (s) return fit([books(s, null)]);
  return fit(parseLedger(tableOf(text), file.name));
}

/** The same two, for a table whose columns the person has named. */
export const statementFrom = (table: string[][], c: Choice, file: string) => notLong(parseCsv(toCsv(arrange(table, c)), file));
export const ledgerFrom = (table: string[][], c: Choice, file: string) => fit(parseLedger(arrange(table, c), file));

/** Any picture the browser can open, as a small JPEG on white. Nothing of the file itself is kept. */
export async function readLogo(file: File): Promise<{ data: string; width: number; height: number }> {
  small(file, 10);
  const picture = await createImageBitmap(file).catch((cause: unknown) => { throw new Error("This picture could not be opened. Use a PNG or JPEG file.", { cause }); });
  const by = Math.min(1, 600 / picture.width, 300 / picture.height), canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(picture.width * by)); canvas.height = Math.max(1, Math.round(picture.height * by));
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#fff"; c.fillRect(0, 0, canvas.width, canvas.height);
  c.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return { data: canvas.toDataURL("image/jpeg", 0.9).split(",")[1]!, width: canvas.width, height: canvas.height };
}
