import type { Proof } from "./proof";

/** Writes the proof as a small PDF with the fonts every reader has, so nothing needs to be loaded or printed. */

// Widths of Helvetica and Helvetica Bold for the characters 32 to 126, in thousandths of the size.
const REGULAR = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];

/** The characters of the PDF's own encoding. Others lose their accent, or become a question mark. */
const EXTRA: Record<string, number> = { "€": 128, "‘": 145, "’": 146, "“": 147, "”": 148, "•": 149, "–": 150, "—": 151, "−": 150, "Š": 138, "Œ": 140, "Ž": 142, "š": 154, "œ": 156, "ž": 158, "Ÿ": 159 };
const PLAIN: Record<string, string> = { ł: "l", Ł: "L", đ: "d", Đ: "D", ı: "i", ħ: "h", "\t": " " };
const codes = (text: string) => [...text].flatMap((ch) => {
  const n = ch.codePointAt(0)!;
  if ((n >= 32 && n < 127) || (n >= 160 && n < 256)) return [n];
  if (EXTRA[ch]) return [EXTRA[ch]];
  const plain = PLAIN[ch] ?? ch.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  return plain && [...plain].every((c) => c >= " " && c <= "~") ? [...plain].map((c) => c.charCodeAt(0)) : [63];
});
const widthOf = (text: string, points: number, bold: boolean) => codes(text).reduce((n, c) => n + ((bold ? BOLD : REGULAR)[c - 32] ?? 556), 0) * points / 1000;
const escaped = (text: string) => codes(text).map((c) => (c === 40 || c === 41 || c === 92 ? `\\${String.fromCharCode(c)}` : c < 127 ? String.fromCharCode(c) : `\\${c.toString(8)}`)).join("");

function wrap(text: string, room: number, points: number, bold: boolean): string[] {
  const out: string[] = [];
  let line = "";
  for (let word of text.split(" ")) {
    while (widthOf(word, points, bold) > room) { // one endless word, such as a reference
      let n = word.length;
      while (widthOf(word.slice(0, n), points, bold) > room) n--;
      if (line) { out.push(line); line = ""; }
      out.push(word.slice(0, n));
      word = word.slice(n);
    }
    const next = line ? `${line} ${word}` : word;
    if (widthOf(next, points, bold) <= room) line = next; else { out.push(line); line = word; }
  }
  return [...out, line];
}

const W = 595, H = 842, SIDE = 64, FOOT = 64;

export function writePdf(p: Proof): Uint8Array {
  const pages: string[][] = [[]];
  let y = H - 84;
  const picture = p.logo && { ...p.logo, bytes: atob(p.logo.data), scale: Math.min(180 / p.logo.width, 56 / p.logo.height) };
  if (picture) {
    const w = picture.width * picture.scale, h = picture.height * picture.scale;
    pages[0]!.push(`q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${SIDE} ${(H - 60 - h).toFixed(2)} cm /L Do Q`);
    y = H - 60 - h - 34;
  }
  const room = (n: number) => { if (y - n < FOOT) { pages.push([]); y = H - 84; } };
  const text = (t: string, x: number, points: number, bold = false, grey = 0) => pages.at(-1)!.push(`BT /${bold ? "B" : "R"} ${points} Tf ${grey} g ${x.toFixed(2)} ${y.toFixed(2)} Td (${escaped(t)}) Tj ET`);
  const paragraph = (t: string, points: number, bold = false, grey = 0) => { for (const l of wrap(t, W - 2 * SIDE, points, bold)) { room(points * 1.4); text(l, SIDE, points, bold, grey); y -= points * 1.4; } };
  paragraph(p.over, 11, false, 0.35);
  y -= 12;
  paragraph(p.title, 22, true);
  y -= 14;
  for (const l of p.lines) {
    const bold = !!l.bold, words = wrap(l.text, W - 2 * SIDE - 110, 11, bold);
    room(words.length * 15 + 10);
    pages.at(-1)!.push(`${bold ? "0 G 1" : "0.8 G 0.5"} w ${SIDE} ${(y + 9).toFixed(2)} m ${W - SIDE} ${(y + 9).toFixed(2)} l S`);
    y -= 7;
    text(l.figure, W - SIDE - widthOf(l.figure, 11, bold), 11, bold);
    for (const w of words) { text(w, SIDE, 11, bold); y -= 15; }
    y -= 3;
  }
  y -= 16;
  for (const n of p.notes) { paragraph(n, 11); y -= 8; }
  for (const s of p.signs) { paragraph(s, 11, true); y -= 4; }
  y -= 6;
  paragraph(p.small, 9, false, 0.35);

  const first = picture ? 7 : 6;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R /Lang (en-GB) >>",
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${first + i * 2} 0 R`).join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    `<< /Title (${escaped(p.title)}) >>`,
    ...(picture ? [`<< /Type /XObject /Subtype /Image /Width ${picture.width} /Height ${picture.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${picture.bytes.length} >>\nstream\n${picture.bytes}\nendstream`] : []),
    ...pages.flatMap((c, i) => [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /R 3 0 R /B 4 0 R >>${picture ? " /XObject << /L 6 0 R >>" : ""} >> /Contents ${first + 1 + i * 2} 0 R >>`, `<< /Length ${c.join("\n").length} >>\nstream\n${c.join("\n")}\nendstream`]),
  ];
  let out = "%PDF-1.4\n";
  const at = objects.map((o, i) => { const start = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return start; });
  const table = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${table}\n%%EOF\n`;
  return Uint8Array.from(out, (c) => c.charCodeAt(0));
}
