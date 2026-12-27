import { unzipSync } from "fflate";

/**
 * Reads every sheet with anything on it as rows of text. Dates come out as 2026-11-30 and figures as plain numbers.
 * Only what an accounting export needs: no formulas are worked out, and nothing in the file is ever run.
 */

const LIMIT = 60_000_000; // unpacked bytes of one part, far above any real export
const text = new TextDecoder();
const unescape = (s: string) =>
  s.replace(/&(?:#x([\da-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_, hex: string, dec: string, name: string) => {
    if (name) return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[name.toLowerCase()]!;
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
/** The text runs inside a string item, leaving out the reading aids Japanese files carry. */
const runs = (xml: string) => [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, "").matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => unescape(m[1]!)).join("");
const attribute = (tag: string, name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag)?.[1];

/** Excel's own date formats, and custom ones that name a day, month or year outside quotes. */
const isDateFormat = (id: number, code: string | undefined) =>
  (id >= 14 && id <= 17) || id === 22 || (id >= 27 && id <= 36) || (code !== undefined && /[dy]/i.test(code.replace(/"[^"]*"|\\.|\[[^\]]*\]|_.|general/gi, "")));

const column = (ref: string) => [.../^[A-Z]+/.exec(ref)?.[0] ?? ""].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const dateOf = (serial: number, from1904: boolean) => new Date(Math.round((serial + (from1904 ? 1462 : 0) - 25569) * 86400000)).toISOString().slice(0, 10);

export function readXlsx(bytes: Uint8Array): string[][][] {
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error("This is the old Excel format, or it is locked with a password. Open it in Excel and save it as .xlsx or CSV.");
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        if (!/(sharedStrings|styles|workbook|worksheets\/[^/]+)\.xml$/i.test(f.name)) return false;
        if (f.originalSize > LIMIT) throw new Error("too large");
        return true;
      },
    });
  } catch (cause) {
    throw new Error((cause as Error).message === "too large" ? "This workbook is too large. Export one bank account, or one year at a time." : "This file is damaged or is not really an Excel file. Export it again, or use CSV.", { cause });
  }
  const part = (re: RegExp) => { const name = Object.keys(files).find((n) => re.test(n)); return name ? text.decode(files[name]) : ""; };
  const shared = [...part(/sharedStrings\.xml$/i).matchAll(/<(?:\w+:)?si(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?si>|<(?:\w+:)?si\s*\/>/g)].map((m) => runs(m[1] ?? ""));
  const styles = part(/styles\.xml$/i);
  const custom = new Map([...styles.matchAll(/<(?:\w+:)?numFmt\s([^>]*)>/g)].map((m) => [Number(attribute(m[1]!, "numFmtId")), unescape(attribute(m[1]!, "formatCode") ?? "")]));
  const formats = [...(/<(?:\w+:)?cellXfs[\s\S]*?<\/(?:\w+:)?cellXfs>/.exec(styles)?.[0] ?? "").matchAll(/<(?:\w+:)?xf(?:\s([^>]*))?>/g)].map((m) => Number(attribute(m[1] ?? "", "numFmtId") ?? 0));
  const from1904 = /date1904="(1|true)"/.test(part(/workbook\.xml$/i));

  const sheets: string[][][] = [];
  const order = (n: string) => Number(/(\d+)\.xml$/.exec(n)?.[1] ?? 0);
  for (const name of Object.keys(files).filter((n) => /worksheets\/[^/]+\.xml$/i.test(n)).sort((a, b) => order(a) - order(b))) {
    const rows: string[][] = [];
    for (const r of text.decode(files[name]).matchAll(/<(?:\w+:)?row(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
      const row: string[] = [];
      let next = 0;
      for (const c of r[1]!.matchAll(/<(?:\w+:)?c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
        const tag = c[1] ?? "", body = c[2] ?? "", ref = attribute(tag, "r"), at = ref ? column(ref) : next;
        next = at + 1;
        if (at < 0 || at > 200) continue;
        const kind = attribute(tag, "t"), value = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(body)?.[1];
        let out = "";
        if (kind === "inlineStr") out = runs(body);
        else if (value === undefined || kind === "e") out = "";
        else if (kind === "s") out = shared[Number(value)] ?? "";
        else if (kind === "str") out = unescape(value);
        else if (kind === "d") out = value.slice(0, 10);
        else {
          const n = Number(value), id = formats[Number(attribute(tag, "s") ?? 0)] ?? 0;
          // Some exports leave their sums for Excel to work out and store a nought until then.
          if (!Number.isFinite(n) || (n === 0 && /<(?:\w+:)?f[\s>/]/.test(body))) out = "";
          else out = n >= 1 && n < 200000 && isDateFormat(id, custom.get(id)) ? dateOf(n, from1904) : String(Number(n.toFixed(6))).replace(/\.\d{3}$/, "$&0"); // 10.1250, so that it is not taken for ten thousand
        }
        while (row.length < at) row.push("");
        row[at] = out.replace(/\s+/g, " ").trim();
      }
      if (row.some(Boolean)) rows.push(row);
    }
    if (rows.length) sheets.push(rows);
  }
  if (sheets.length) return sheets;
  throw new Error("There is nothing on any sheet of this workbook.");
}
