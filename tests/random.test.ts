import { expect, test } from "vitest";
import { parseStatement } from "../src/core/parse";
import type { Page, Word } from "../src/core/types";

/** Thousands of invented statements in every mix of layout habits, each compared with the payments that went in. */
function generator(seed: number) {
  const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  return { chance: (p: number) => next() < p, int: (a: number, b: number) => a + Math.floor(next() * (b - a + 1)), of: <T>(list: T[]) => list[Math.floor(next() * list.length)]! };
}
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const gbp = (p: number) => (Math.abs(p) / 100).toLocaleString("en-GB", { minimumFractionDigits: 2 });

function statement(seed: number) {
  const g = generator(seed * 7919 + 13);
  const year = 2026, first = g.int(0, 330);
  const day = (n: number) => new Date(Date.UTC(year, 0, 1 + n)).toISOString().slice(0, 10);
  const style = g.of(["slash", "short", "year"]), print = (iso: string) => {
    const [y, m, d] = iso.split("-") as [string, string, string];
    return style === "slash" ? `${d}/${m}/${y}` : style === "short" ? `${d} ${MON[+m - 1]}` : `${d} ${MON[+m - 1]} ${y}`;
  };
  const o = {
    columns: g.of(["inout", "outin", "signed"]), datePerDay: g.chance(0.4), balancePerDay: g.chance(0.4), wrap: g.of(["none", "after", "before"]),
    headings: g.chance(0.6), carried: g.chance(0.5), summary: g.chance(0.5), closing: g.chance(0.6), newest: g.chance(0.2), pound: g.chance(0.3), gap: g.chance(0.3),
  };
  if (o.newest) o.datePerDay = o.balancePerDay = o.carried = false;
  const opening = g.int(-20000, 500000);
  let at = first, balance = opening;
  const rows = Array.from({ length: g.int(4, 45) }, () => {
    at += g.of([0, 0, 1, 2]);
    const amount = g.int(1, 90000) * (g.chance(0.3) ? 1 : -1);
    balance += amount;
    return { date: day(at), name: g.of(["OAK LTD", "HILL & CO", "RYMAN LEEDS", "J SMITH", "NEW BALANCE YORK", "TOTAL FUEL"]), amount, balance };
  });
  const closing = balance;
  const pages: Page[] = [];
  let page: Word[] = [], y = 0;
  const L = (text: string, x: number) => page.push({ text, x, right: x + text.length * 4.4, y });
  const R = (text: string, right: number) => page.push({ text, x: right - text.length * 4.4, right, y });
  const money = (p: number) => (p < 0 ? "-" : "") + (o.pound ? "£" : "") + gbp(p);
  const outX = o.columns === "outin" ? 350 : 430, inX = o.columns === "outin" ? 430 : 350;
  const heading = () => {
    L("Date", 50); L("Description", 115); R("Balance", 540);
    if (o.columns === "signed") R("Amount", 430); else { R("Money out", outX); R("Money in", inX); }
    y += 14;
  };
  const open = (n: number) => {
    page = []; pages.push(page); y = 40;
    if (n === 0) {
      L(`${print(day(first - 1))}${style === "short" ? ` ${day(first - 1).slice(0, 4)}` : ""} to ${print(day(at + 1))}${style === "short" ? ` ${day(at + 1).slice(0, 4)}` : ""}`, 50); y += 14;
      if (o.summary) { L("Opening balance", 330); R(money(opening), 540); y += 14; L("Closing balance", 330); R(money(closing), 540); y += 14; }
    }
    y += 30;
    if (n === 0 || o.headings) heading();
  };
  open(0);
  const list = o.newest ? [...rows].reverse() : rows;
  if (!o.newest && !o.summary) { L("Balance brought forward", 115); R(money(opening), 540); y += 14; }
  const perPage = g.int(8, 20);
  list.forEach((r, i) => {
    const fresh = i > 0 && i % perPage === 0;
    if (fresh) {
      if (o.carried) { L("Balance carried forward", 115); R(money(list[i - 1]!.balance), 540); }
      open(1);
      if (o.carried) { L("Balance brought forward", 115); R(money(list[i - 1]!.balance), 540); y += 14; }
    }
    const newDay = i === 0 || list[i - 1]!.date !== r.date, last = i === list.length - 1 || list[i + 1]!.date !== r.date;
    if (!o.datePerDay || newDay) L(print(r.date), 50);
    if (o.wrap === "before") { L(`${r.name} REF`, 115); y += 10; L("LEEDS GB", 115); } else L(r.name, 115);
    if (o.columns === "signed") R(money(r.amount), 430); else R((o.pound ? "£" : "") + gbp(r.amount), r.amount > 0 ? inX : outX);
    if (!o.balancePerDay || last || (o.carried && (i + 1) % perPage === 0)) R(money(r.balance), 540);
    if (o.wrap === "after") { y += 10; L("CARD 1234", 115); }
    y += o.gap ? 22 : 13;
  });
  if (o.closing && !o.newest) { L("Closing balance", 115); R(money(closing), 540); }
  y = 800; L("Example Bank plc. Registered in England.", 50);
  return { pages, rows, o };
}

test("3,000 random statements: every payment right, and none called wrong", () => {
  const wrong: string[] = [], doubted: string[] = [];
  for (let seed = 1; seed <= 3000; seed++) {
    const { pages, rows, o } = statement(seed);
    let got = "", status = "";
    try {
      const s = parseStatement(pages, "x");
      got = s.rows.map((r) => `${r.date} ${r.amount}`).join();
      status = s.check.status;
    } catch (e) { got = (e as Error).message; }
    if (got !== rows.map((r) => `${r.date} ${r.amount}`).join()) wrong.push(`${seed} ${status} ${JSON.stringify(o)}`);
    else if (status !== "matched") doubted.push(`${seed} ${status} ${JSON.stringify(o)}`);
  }
  expect({ wrong: wrong.length, doubted: doubted.length, first: [...wrong.slice(0, 3), ...doubted.slice(0, 3)] }).toEqual({ wrong: 0, doubted: 0, first: [] });
}, 60000);
