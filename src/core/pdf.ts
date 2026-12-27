import type { Page, Word } from "./types";

interface TextItem { str: string; transform: number[]; width: number }
/** The part of pdf.js this file uses, so tests and the browser can each pass their own build. */
export interface PdfLib {
  getDocument(src: { data: Uint8Array; password?: string; isEvalSupported?: boolean; verbosity?: number }): {
    promise: Promise<{
      numPages: number;
      getPage(n: number): Promise<{
        getViewport(o: { scale: number }): { height: number };
        getTextContent(): Promise<{ items: unknown[] }>;
      }>;
      }>;
    destroy(): Promise<void>;
  };
}

/** The PDF asks for a password, or the one given was wrong. */
export class Locked extends Error {
  constructor(message: string, options: ErrorOptions) { super(message, options); this.name = "Locked"; }
}

export async function readPdf(lib: PdfLib, data: Uint8Array, password?: string): Promise<Page[]> {
  if (!data.length) throw new Error("This file is empty. Download it from the bank again.");
  const task = lib.getDocument({ data, isEvalSupported: false, verbosity: 0, ...(password ? { password } : {}) });
  try {
    const doc = await task.promise;
    const pages: Page[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const { height } = page.getViewport({ scale: 1 });
      const words: Word[] = [];
      for (const item of (await page.getTextContent()).items as TextItem[]) {
        // Text with no width is hidden: accessibility labels the reader of the page never sees.
        if (!item.str?.trim() || item.width < item.str.length * 0.3) continue;
        const x = item.transform[4]!, y = height - item.transform[5]!;
        words.push({ text: item.str.trim(), x, right: x + item.width, y });
      }
      pages.push(words);
    }
    if (pages.every((p) => p.length === 0))
      throw new Error("This looks like a scan or photo, so there is no text to read. Download the PDF from your online banking instead.");
    return pages;
  } catch (err) {
    if ((err as Error).name === "PasswordException")
      throw new Locked(password ? "That password does not open this PDF." : "This PDF is locked with a password.", { cause: err });
    if (["InvalidPDFException", "FormatError"].includes((err as Error).name))
      throw new Error("This file is damaged or is not really a PDF. Download it from the bank again.", { cause: err });
    throw err;
  } finally {
    await task.destroy();
  }
}
