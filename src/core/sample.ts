import { checkBalances } from "./check";
import { iso } from "./dates";
import type { Ledger } from "./ledger";
import type { Row, Statement } from "./types";

/** One invented month of an invented joiner. The books hold four mistakes that together make £412.60. */
const REGULAR: [day: number, bank: string, books: string, pence: number][] = [
  [2, "OAKFIELD LTD FP 03/11", "Oakfield Ltd, invoice 109", 82000], [2, "TRAVIS PERKINS LEEDS", "Travis Perkins", -21475], [3, "SHELL WETHERBY", "Shell", -6240],
  [3, "VODAFONE LTD DD", "Vodafone", -2800], [4, "HOWDENS JOINERY CO", "Howdens Joinery", -64410], [5, "M DOYLE KITCHEN", "M Doyle, invoice 110", 145000],
  [5, "SCREWFIX DIRECT", "Screwfix", -3298], [6, "AVIVA INSURANCE DD", "Aviva Insurance", -4815], [9, "PENNINE TIMBER MERCH", "Pennine Timber", -38620],
  [9, "GREGGS OTLEY", "Greggs", -785], [10, "HILLSIDE DENTAL FP", "Hillside Dental, invoice 111", 96000], [11, "SHELL WETHERBY", "Shell", -6240],
  [12, "OAKFIELD LTD FP", "Oakfield Ltd, invoice 112", 82000], [13, "LEEDS CITY COUNCIL DD", "Leeds City Council", -18200], [16, "AXMINSTER TOOLS", "Axminster Tools", -12999],
  [17, "TRAVIS PERKINS LEEDS", "Travis Perkins", -21475], [18, "HARLOW HOMES INV 118", "Harlow Homes, invoice 118", 31000], [18, "ADOBE SYSTEMS", "Adobe", -1698],
  [19, "SHELL WETHERBY", "Shell", -5890], [20, "PENNINE TIMBER MERCH", "Pennine Timber", -27750], [23, "S PATEL SO WAGES", "S Patel wages", -128000],
  [24, "M DOYLE KITCHEN", "M Doyle, invoice 113", 45000], [25, "TOOLSTATION LEEDS", "Toolstation", -4418], [27, "HMRC VAT DD", "HMRC VAT", -61240], [30, "MONTHLY ACCOUNT FEE", "Account fee", -750],
];
const YEAR = 2026, MONTH = 11, OPENING = 786389;
const on = (day: number) => iso(YEAR, MONTH, day);
const inOrder = <T extends { date: string }>(rows: T[]) => rows.map((r, i) => [r, i] as const).sort(([a, i], [b, j]) => a.date.localeCompare(b.date) || i - j).map(([r]) => r);

export function sampleAccount(): { name: string; statements: Statement[]; ledger: Ledger } {
  const bank: Row[] = inOrder([
    ...REGULAR.map(([d, description, , amount]) => ({ date: on(d), description, amount, balance: null })),
    { date: on(14), description: "BRITISH GAS DD", amount: -18640, balance: null },
    { date: on(19), description: "SCREWFIX DIRECT", amount: -5490, balance: null },
    { date: on(26), description: "TOOLSTATION REFUND", amount: 9280, balance: null },
  ]);
  const books: Row[] = inOrder([
    ...REGULAR.map(([d, , description, amount]) => ({ date: on(d), description, amount, balance: null })),
    { date: on(18), description: "Harlow Homes, invoice 118", amount: 31000, balance: null },
    { date: on(19), description: "Screwfix", amount: -4590, balance: null },
  ]);
  const start = OPENING;
  let run = start;
  const rows = bank.map((r) => ({ ...r, balance: (run += r.amount) }));
  const statement: Statement = { file: "Harlow Joinery, November statement", account: "ending 5678", opening: start, closing: run, rows, check: checkBalances(rows, start, run), notes: [] };
  return { name: "Current account", statements: [statement], ledger: { file: "Harlow Joinery, bank account in the books", account: "Current account", opening: start, closing: start + books.reduce((n, r) => n + r.amount, 0), rows: books, notes: [] } };
}

type Slip = "missing" | "twice" | "typed" | "late";
/** A made-up account over several months: what comes back every month, a few sales, and the slips given by month. */
function invented(o: { name: string; file: string; number: string; opening: number; months: number[]; monthly: [day: number, bank: string, books: string, pence: number][]; sales: [bank: string, books: string, pence: number][]; slips: Partial<Record<number, Slip>> }): { name: string; statements: Statement[]; ledger: Ledger } {
  const statements: Statement[] = [], books: Row[] = [];
  let run = o.opening;
  for (const m of o.months) {
    const at = (d: number) => iso(YEAR, m, d), slip = o.slips[m];
    const all = [...o.monthly.map(([d, bank, entry, pence], i) => ({ date: at(d), bank, entry, pence: i % 3 ? pence : pence - m * 37 })), ...o.sales.map(([bank, entry, pence], i) => ({ date: at(4 + ((i * 7 + m) % 23)), bank, entry: `${entry} ${m * 10 + i}`, pence: pence + m * 1250 * (i + 1) }))].sort((a, b) => a.date.localeCompare(b.date));
    const start = run, rows = all.map((x) => ({ date: x.date, description: x.bank, amount: x.pence, balance: (run += x.pence) }));
    statements.push({ file: `${o.file}, ${at(1).slice(0, 7)} statement`, account: `ending ${o.number}`, opening: start, closing: run, rows, period: [at(1), iso(YEAR, m, new Date(Date.UTC(YEAR, m, 0)).getUTCDate())], check: checkBalances(rows, start, run), notes: [] });
    all.forEach((x, i) => {
      const hit = i === 3, entry = { date: x.date, description: x.entry, amount: x.pence, balance: null };
      if (hit && slip === "missing") return;
      books.push(hit && slip === "typed" ? { ...entry, amount: x.pence + (x.pence < 0 ? -900 : 900) } : entry);
      if (hit && slip === "twice") books.push(entry);
    });
    if (slip === "late") books.push({ date: at(28), description: "Cheque 000431, Pennine Print", amount: -14400, balance: null });
  }
  return { name: o.name, statements, ledger: { file: `${o.file}, books`, account: o.name, opening: o.opening, closing: o.opening + books.reduce((n, r) => n + r.amount, 0), rows: inOrder(books), notes: [] } };
}

/** More invented clients, so the board has something on it. */
export const sampleClients = (): { id: string; client: string; accounts: { name: string; statements: Statement[]; ledger: Ledger }[] }[] => [
  { id: "sample-cafe", client: "Nettle and Rye Cafe", accounts: [
    invented({ name: "Current account", file: "Nettle and Rye current", number: "2214", opening: 418230, months: [8, 9, 10, 11], monthly: [[1, "CANAL ST PROPERTY SO", "Canal Street Property, rent", -125000], [5, "OATLEY DAIRY DD", "Oatley Dairy", -21840], [9, "BEANHOUSE ROASTERS", "Beanhouse Roasters", -38460], [15, "CLEARWATER UTILITIES", "Clearwater Utilities", -7420], [26, "PAYROLL J OKAFOR", "J Okafor wages", -142000]], sales: [["CARD TAKINGS TILLPOINT", "Tillpoint takings", 132400], ["CARD TAKINGS TILLPOINT", "Tillpoint takings", 141850], ["CARD TAKINGS TILLPOINT", "Tillpoint takings", 128900]], slips: { 10: "twice", 11: "typed" } }),
    invented({ name: "Credit card", file: "Nettle and Rye card", number: "9031", opening: -8640, months: [9, 10, 11], monthly: [[3, "PACKHORSE SUPPLIES", "Packhorse Supplies", -6480], [12, "HALCYON FLOWERS", "Halcyon Flowers", -3250], [17, "TIDYWARE LTD", "Tidyware", -4785], [24, "PAYMENT RECEIVED THANK YOU", "Payment from current account", 14000]], sales: [], slips: { 11: "missing" } }),
  ] },
  { id: "sample-studio", client: "Lantern Studio", accounts: [
    invented({ name: "Business account", file: "Lantern Studio", number: "7750", opening: 962400, months: [7, 8, 9, 10, 11], monthly: [[2, "FOUNDRY WORKSPACE DD", "Foundry Workspace", -48000], [8, "NIMBUS SOFTWARE", "Nimbus Software", -5400], [14, "KESTREL INSURANCE DD", "Kestrel Insurance", -3975], [28, "T LINDQVIST SO", "T Lindqvist drawings", -180000]], sales: [["BRIGHTWATER PRESS FP", "Brightwater Press, invoice", 214000], ["ALDER AND FINCH FP", "Alder and Finch, invoice", 86500]], slips: { 11: "late" } }),
  ] },
];
