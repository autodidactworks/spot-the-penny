import { sameAccount } from "./match";
import type { Row, Statement } from "./types";

/** Same day and amount, and no printed balance that says otherwise. */
const alike = (a: Row, b: Row) => a.date === b.date && a.amount === b.amount && (a.balance === null || b.balance === null || a.balance === b.balance);

const inRange = (rows: Row[], from: string, to: string) => rows.filter((r) => r.date >= from && r.date <= to);

/** Pairs up the rows two files share. Each row is used once, so repeats inside one file stay real. */
function pairs(a: Statement, b: Statement, strict: boolean): { shared: number; rows: number[]; balances: number } {
  const ends = (s: Statement) => [s.rows[0]!.date, s.rows.at(-1)!.date].sort() as [string, string];
  const [af, al] = ends(a), [bf, bt] = ends(b), from = af > bf ? af : bf, to = al < bt ? al : bt;
  /** One file holds all of this day, because it goes on before and after it or both start or end there on the same balance. So the same payment is in both. */
  const whole = (d: string) => (d > af && d < al) || (d > bf && d < bt)
    || (d === af && d === bf && a.opening !== null && a.opening === b.opening) || (d === al && d === bt && a.closing !== null && a.closing === b.closing);
  const free = new Map<string, Row[]>();
  for (const r of a.rows) free.set(`${r.date}|${r.amount}`, [...(free.get(`${r.date}|${r.amount}`) ?? []), r]);
  const rows: number[] = [];
  let balances = 0;
  b.rows.forEach((r, i) => {
    const list = free.get(`${r.date}|${r.amount}`) ?? [];
    let at = list.findIndex((x) => x.balance !== null && x.balance === r.balance);
    if (at >= 0) balances++;
    else if (!strict) at = list.findIndex((x) => alike(x, r));
    // The balances differ when the files print a day in another order.
    if (at < 0 && whole(r.date) && list.length) at = 0;
    if (at < 0) return;
    list.splice(at, 1);
    rows.push(i);
  });
  const shared = from > to ? 0 : Math.min(inRange(a.rows, from, to).length, inRange(b.rows, from, to).length);
  return { shared, rows, balances };
}

/** One statement starts on the day and at the balance where the other stopped, so equal payments that day are two payments unless their printed balances match too. */
const follow = (a: Statement, b: Statement) => a.closing !== null && a.closing === b.opening && a.rows.at(-1)!.date <= b.rows[0]!.date;

export interface Repeats {
  /** Rows an earlier file of the same account already holds. */
  found: { statement: number; row: number }[];
  /** Files with no account number that look like a repeat of another. A person has to decide. */
  maybe: { statement: number; like: number; rows: number }[];
}

export function findRepeats(statements: Statement[]): Repeats {
  const found: Repeats["found"] = [], maybe: Repeats["maybe"] = [];
  statements.forEach((s, si) => {
    const taken = new Set<number>();
    for (let e = 0; e < si; e++) {
      const earlier = statements[e]!;
      if (!s.rows.length || !earlier.rows.length || (s.account && earlier.account && !sameAccount(s, earlier))) continue;
      const p = pairs(earlier, s, follow(earlier, s) || follow(s, earlier));
      const most = p.shared > 0 && p.rows.length >= p.shared * 0.8;
      // Matching balances give the account away even when a file leaves its number out.
      const same = sameAccount(s, earlier);
      if (same || (most && (p.balances >= 2 || p.balances === p.shared))) for (const r of p.rows) taken.add(r);
      else if (most) maybe.push({ statement: si, like: e, rows: p.rows.length });
    }
    for (const row of [...taken].sort((a, b) => a - b)) found.push({ statement: si, row });
  });
  return { found, maybe };
}
