const MONEY = /^([-+–−(])?\s*£?\s*([-+–−])?\s*(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})\)?\s*(CR|DR|OD|D|-|\+)?$/i;

export interface Money {
  pence: number;
  /** "in" or "out" when the text itself says so, otherwise null. */
  sign: "in" | "out" | null;
  /** True when the sign was printed as the letters CR or DR. Cards use these and minus signs in opposite ways. */
  lettered: boolean;
}

export function parseMoney(text: string): Money | null {
  const tidy = text
    .replace(/\bGBP\b/gi, "")
    .trim()
    .replace(/\.+$/, "")
    // Some PDFs split a number inside the pence, as in "23,235.1 5".
    .replace(/\.\s?(\d)\s?(\d)(?=\D|$)/, ".$1$2");
  const m = MONEY.exec(tidy);
  if (!m) return null;
  const pence = Number(m[3]!.replace(/,/g, "")) * 100 + Number(m[4]);
  const lead = m[1] ?? m[2];
  const tail = m[5]?.toUpperCase();
  const out = (lead && lead !== "+") || tail === "DR" || tail === "OD" || tail === "D" || tail === "-";
  const into = lead === "+" || tail === "CR" || tail === "+";
  return { pence, sign: out ? "out" : into ? "in" : null, lettered: /^(CR|DR|D)$/.test(tail ?? "") };
}

export const signed = (m: Money) => (m.sign === "out" ? -m.pence : m.pence);

export const pounds = (pence: number) =>
  (pence < 0 ? "-£" : "£") + (Math.abs(pence) / 100).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** An amount a person typed, such as 1,250 or £12.50. Null when it is not a plain amount above nothing. */
export function typedPounds(text: string): number | null {
  const m = /^£?\s*(\d{1,3}(?:,\d{3})+|\d{1,8})(?:\.(\d{1,2}))?$/.exec(text.trim());
  return m ? Number(m[1]!.replace(/,/g, "")) * 100 + Number((m[2] ?? "").padEnd(2, "0")) || null : null;
}
