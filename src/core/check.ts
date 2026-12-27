import type { Check, Row } from "./types";

/** Re-adds the statement and compares it with every balance the bank printed. */
export function checkBalances(rows: Row[], opening: number | null, closing: number | null): Check {
  const breaks: Check["breaks"] = [];
  let running = opening;
  let compared = 0;
  rows.forEach((r, i) => {
    if (running !== null) running += r.amount;
    if (r.balance === null) return;
    if (running !== null) {
      compared++;
      if (running !== r.balance) breaks.push({ row: i, difference: r.balance - running });
    }
    running = r.balance;
  });
  if (closing !== null && running !== null) {
    compared++;
    if (running !== closing) breaks.push({ row: rows.length - 1, difference: closing - running });
  }
  // Rows before the first printed balance, or after the last one, were never compared with anything.
  const head = opening === null && rows.length > 0 && rows[0]!.balance === null;
  const tail = closing === null && rows.length > 0 && rows.at(-1)!.balance === null;
  return { status: breaks.length ? "mismatch" : compared === 0 || head || tail ? "unchecked" : "matched", breaks };
}
