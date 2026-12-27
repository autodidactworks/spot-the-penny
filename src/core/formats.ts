import { checkBalances } from "./check";
import { iso, isDate } from "./dates";
import { accountOf } from "./match";
import type { Row, Statement } from "./types";

/**
 * Statements in the formats banks make for software: OFX (also saved as QFX or QBO), QIF, MT940 and CAMT.053. MT940 and
 * CAMT print the balance at both ends, so their lines can be proven. OFX and QIF do not, and the result says so.
 */

const unescape = (s: string) => s.replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, n: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"' })[n] ?? "'");
const tidy = (...parts: (string | undefined)[]) => [...new Set(parts.map((p) => unescape(p ?? "").replace(/\s+/g, " ").trim()).filter(Boolean))].join(" ") || "No description";
const NOT_POUNDS = "This file is not in pounds. Only pound accounts can be read.";

/** 1234.5, 1234,50 or 1,234.50 in pence. */
function pence(text: string): number {
  const t = text.trim().replace(/\s/g, "").replace(/,(?=\d{1,2}$)/, ".").replace(/,/g, "");
  if (!/^[-+]?\d*\.?\d*$/.test(t) || !/\d/.test(t)) throw new Error("An amount in this file could not be read, so nothing was added.");
  return Math.round(Number(t) * 100);
}
const dateOf = (y: number, m: number, d: number) => { const s = iso(y, m, d); if (!isDate(s)) throw new Error("A date in this file could not be read, so nothing was added."); return s; };
const compact = (t: string) => dateOf(Number(t.slice(0, 4)), Number(t.slice(4, 6)), Number(t.slice(6, 8)));

function finish(file: string, account: string | null, rows: Row[], opening: number | null, closing: number | null): Statement {
  if (!rows.length) throw new Error("There are no payments in this file.");
  if (rows[0]!.date > rows.at(-1)!.date) rows.reverse();
  const inOrder = rows.map((r, i) => [r, i] as const).sort(([a, i], [b, j]) => a.date.localeCompare(b.date) || i - j).map(([r]) => r);
  return { file, ...accountOf(account && /\d{4}$/.test(account) ? account : null), opening, closing, rows: inOrder, check: checkBalances(inOrder, opening, closing), notes: [] };
}

/** What one statement of a file with several says. `at` is the day of its closing balance. */
interface Part { at: string; opening: number | null; closing: number | null; rows: Row[] }
/** Puts the statements of a file in order, whichever way the bank lists them, and ties each closing balance to its last line. */
function chain(file: string, account: string | null, parts: Part[]): Statement {
  const order = parts.map((p, i) => [p, i] as const).sort(([a, i], [b, j]) => a.at.localeCompare(b.at) || i - j).map(([p]) => p);
  const rows = order.flatMap((p) => {
    const list = p.rows.length && p.rows[0]!.date > p.rows.at(-1)!.date ? [...p.rows].reverse() : p.rows, sorted = list.map((r, i) => [r, i] as const).sort(([a, i], [b, j]) => a.date.localeCompare(b.date) || i - j).map(([r]) => r);
    return sorted.map((r, i) => (i === sorted.length - 1 ? { ...r, balance: p.closing } : r));
  });
  return finish(file, account, rows, order[0]?.opening ?? null, order.at(-1)?.closing ?? null);
}

function ofx(text: string, file: string): Statement {
  // Older files leave the closing tags out, so a value ends at the next tag or the end of its line.
  const value = (block: string, tag: string) => new RegExp(`<${tag}>([^<\\r\\n]*)`, "i").exec(block)?.[1]?.trim();
  const money = value(text, "CURDEF");
  if (money && money.toUpperCase() !== "GBP") throw new Error(NOT_POUNDS);
  if ((text.match(/<(?:CC)?STMTRS>/gi) ?? []).length > 1) throw new Error("This file holds more than one account. Download each account by itself.");
  const rows = text.split(/<STMTTRN>/i).slice(1).map((t): Row => {
    const block = t.split(/<\/STMTTRN>|<\/BANKTRANLIST>/i)[0]!, when = value(block, "DTPOSTED") ?? "", number = value(block, "CHECKNUM");
    return { date: compact(when), description: tidy(value(block, "NAME"), value(block, "MEMO"), number && `cheque ${number}`), amount: pence(value(block, "TRNAMT") ?? ""), balance: null };
  }).filter((r) => r.amount);
  const end = /<LEDGERBAL>([\s\S]*?)(?:<\/LEDGERBAL>|<AVAILBAL>|$)/i.exec(text)?.[1] ?? "", balance = value(end, "BALAMT"), asOf = value(end, "DTASOF"), last = rows.map((r) => r.date).sort().at(-1), until = value(text, "DTEND");
  // A balance of the day of the download says nothing about a statement that ended weeks before.
  const fits = (d: string) => !!last && d >= last && (!until || (Date.parse(d) - Date.parse(compact(until))) / 86400000 <= 1);
  return finish(file, value(text, "ACCTID")?.replace(/\D/g, "") ?? null, rows, null, balance && last && (!asOf || fits(compact(asOf))) ? pence(balance) : null);
}

export const EITHER_WAY = "Every date in this file could have the day or the month first. They were read with the day first.";

function qif(text: string, file: string, monthFirst: boolean): Statement {
  const kind = /^!Type:\s*(\w+)/im.exec(text)?.[1];
  if (kind && !/^(bank|ccard|cash|oth)/i.test(kind)) throw new Error("This QIF file is not a list of bank payments.");
  if ((text.match(/^!Type:\s*(?:bank|ccard|cash|oth)[^!]*?^D/gim) ?? []).length > 1) throw new Error("This file holds more than one account. Export each account by itself.");
  const all = text.replace(/^!.*$/gm, "").split(/^\^.*$/m).map((r) => new Map(r.split(/\r?\n/).filter(Boolean).reverse().map((l) => [l[0]!, l.slice(1).trim()] as const))).filter((r) => r.has("D"));
  // Quicken writes the balance an account starts with as if it were a payment.
  const start = all.find((r) => /^opening balance$/i.test(r.get("P") ?? "")), records = all.filter((r) => r !== start);
  const parts = records.map((r) => (r.get("D")!.match(/\d+/g) ?? []).map(Number)), wide = parts.some(([a]) => a! > 12 && a! < 32), shown = parts.some(([, b]) => b! > 12), turned = shown || (monthFirst && !wide), unsure = !wide && !shown && !monthFirst && parts.some(([a, b]) => a! < 32 && a !== b);
  if (wide && shown) throw new Error("Some dates in this file have the day first and others the month first, so none can be trusted.");
  const rows = records.map((r, i): Row => {
    const [a = 0, b = 0, c = 0] = parts[i]!, date = a > 1000 ? dateOf(a, b, c) : dateOf(c < 100 ? 2000 + c : c, turned ? a : b, turned ? b : a), number = r.get("N");
    return { date, description: tidy(r.get("P"), r.get("M"), number && /^\d+$/.test(number) ? `cheque ${number}` : undefined), amount: pence(r.get("T") ?? r.get("U") ?? ""), balance: null };
  }).filter((r) => r.amount);
  const out = finish(file, null, rows, start ? pence(start.get("T") ?? start.get("U") ?? "") : null, null);
  return unsure ? { ...out, notes: [EITHER_WAY] } : out;
}

function mt940(text: string, file: string): Statement {
  // A field starts with its number between colons and can go on over several lines.
  const fields = [...text.replace(/\r/g, "").matchAll(/^:(\d\d[A-Z]?):([\s\S]*?)(?=^:\d\d[A-Z]?:|^-\}?|(?![\s\S]))/gm)].map((m) => [m[1]!, m[2]!.trim()] as const);
  const balance = (t: string) => { const m = /^([CD])\d{6}([A-Z]{3})([\d,]+)/.exec(t); if (!m) throw new Error("A balance in this file could not be read, so nothing was added."); if (m[2] !== "GBP") throw new Error(NOT_POUNDS); return (m[1] === "D" ? -1 : 1) * pence(m[3]!); };
  if (new Set(fields.filter(([n]) => n === "25").map(([, t]) => t)).size > 1) throw new Error("This file holds more than one account. Download each account by itself.");
  const parts: Part[] = [], dated = (t: string) => dateOf(2000 + Number(t.slice(1, 3)), Number(t.slice(3, 5)), Number(t.slice(5, 7)));
  for (const [n, t] of fields) {
    const now = parts.at(-1);
    if (n.startsWith("60")) parts.push({ at: "", opening: balance(t), closing: null, rows: [] });
    else if (!now) continue;
    else if (n.startsWith("62")) { now.closing = balance(t); now.at = dated(t); }
    else if (n === "61") {
      const m = /^(\d{2})(\d{2})(\d{2})(\d{4})?(R?[CD])[A-Z]?(\d[\d,]*)(?:[A-Z][A-Z0-9]{3})?([^\n]*)/.exec(t);
      if (!m) throw new Error("A payment in this file could not be read, so nothing was added.");
      // The first date is when interest starts to count. The second, without a year, is the day it was booked.
      const year = 2000 + Number(m[1]), month = Number(m[2]), booked = Number(m[4]?.slice(0, 2));
      const date = m[4] ? dateOf(year + (booked - month > 6 ? -1 : month - booked > 6 ? 1 : 0), booked, Number(m[4].slice(2))) : dateOf(year, month, Number(m[3]));
      now.rows.push({ date, description: tidy(m[7]!.split("//")[0]), amount: (m[5] === "C" || m[5] === "RD" ? 1 : -1) * pence(m[6]!), balance: null });
    } else if (n === "86" && now.rows.length && now.closing === null) {
      const said = t.replace(/\n/g, " ").replace(/\?\d\d/g, " ").replace(/\/[A-Z]{3,4}\//g, " ");
      if (said.trim()) now.rows.at(-1)!.description = tidy(said);
    }
  }
  return chain(file, fields.find(([n]) => n === "25")?.[1].replace(/[^\d]/g, "") ?? null, parts);
}

function camt(text: string, file: string): Statement {
  const xml = text.replace(/<(\/?)\w+:/g, "<$1"), all = (s: string, tag: string) => [...s.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "g"))].map((m) => m[1]!), one = (s: string, tag: string) => all(s, tag)[0];
  const money = (s: string) => { const m = /<Amt\s+Ccy="([A-Z]{3})"\s*>([^<]*)</.exec(s); if (!m) throw new Error("An amount in this file could not be read, so nothing was added."); if (m[1] !== "GBP") throw new Error(NOT_POUNDS); return (/<CdtDbtInd>\s*(\w+)/.exec(s)?.[1] === "DBIT" ? -1 : 1) * pence(m[2]!); };
  const reports = [...all(xml, "Stmt"), ...all(xml, "Rpt")], ids = new Set(reports.map((s) => { const a = one(s, "Acct") ?? ""; return one(a, "IBAN") ?? one(a, "Id") ?? ""; }));
  if (ids.size > 1) throw new Error("This file holds more than one account. Download each account by itself.");
  const day = (s: string) => compact((/<Dt(?:Tm)?>\s*(\d{4}-\d\d-\d\d)/.exec(s)?.[1] ?? "").replace(/-/g, "") || "0");
  const balance = (s: string, code: string) => all(s, "Bal").find((x) => x.includes(`<Cd>${code}</Cd>`)), balanceOf = (s: string, code: string) => { const b = balance(s, code); return b ? money(b) : null; };
  const parts = reports.map((s): Part => { const end = one(balance(s, "CLBD") ?? "", "Dt"); return { at: end ? day(end.includes("<Dt") ? end : `<Dt>${end}`) : "", opening: balanceOf(s, "OPBD") ?? balanceOf(s, "PRCD"), closing: balanceOf(s, "CLBD"), rows: all(s, "Ntry").filter((e) => !/<Sts>\s*(?:<Cd>)?\s*PDNG/.test(e)).map((e): Row => {
    // The party on the other side: who was paid when money went out, and who paid when it came in.
    const head = e.replace(/<NtryDtls>[\s\S]*<\/NtryDtls>/, ""), amount = money(head), party = one(e, amount < 0 ? "Cdtr" : "Dbtr");
    return { date: day(one(e, "BookgDt") ?? one(e, "ValDt") ?? ""), description: tidy(party && one(party, "Nm"), one(e, "Ustrd"), party ? undefined : one(e, "AddtlNtryInf")), amount, balance: null };
  }).filter((r) => r.amount) }; });
  for (const p of parts) p.at ||= p.rows.map((r) => r.date).sort().at(-1) ?? "";
  return chain(file, [...ids][0]?.replace(/\D/g, "") || null, parts.filter((p) => p.at));
}

/** Reads a file made for software. Null when it is none of these, so the caller can try it as a table. */
export function parseBankFile(text: string, file: string, monthFirst = false): Statement | null {
  const start = text.slice(0, 4000);
  if (/OFXHEADER|<OFX>/i.test(start)) return ofx(text, file);
  if (/^\s*!(Type|Account|Option)/im.test(start) && /^\^/m.test(text)) return qif(text, file, monthFirst);
  if (/^:20:/m.test(start) && /^:60[FM]:/m.test(text)) return mt940(text, file);
  if (/BkToCstmr(Stmt|AcctRpt)/.test(start)) return camt(text, file);
  return null;
}
