// Writes made-up statement PDFs that imitate common UK bank layouts, plus the
// answers the parser must reach. All names and numbers are invented.
import PDFDocument from "pdfkit";
import { createWriteStream, writeFileSync, mkdirSync } from "node:fs";

mkdirSync("samples", { recursive: true });
const gbp = (p) => (Math.abs(p) / 100).toLocaleString("en-GB", { minimumFractionDigits: 2 });
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const parts = (iso) => iso.split("-").map(Number);
const dMon = (iso) => `${String(parts(iso)[2]).padStart(2, "0")} ${MON[parts(iso)[1] - 1]}`;
const dMonYY = (iso) => `${dMon(iso)} ${String(parts(iso)[0]).slice(2)}`;
const slash = (iso) => iso.split("-").reverse().join("/");

function pdf(name, draw, more = {}) {
  const doc = new PDFDocument({ size: "A4", margin: 0, ...more });
  const out = createWriteStream(`samples/${name}.pdf`);
  doc.pipe(out);
  draw(doc);
  doc.end();
  return new Promise((r) => out.on("finish", r));
}
const L = (doc, s, x, y, size = 9) => doc.fontSize(size).text(s, x, y, { lineBreak: false });
const R = (doc, s, right, y, size = 9) => {
  doc.fontSize(size);
  doc.text(s, right - doc.widthOfString(s), y, { lineBreak: false });
};
const answers = {};
const record = (name, opening, rows) => {
  let b = opening;
  for (const r of rows) b += r[2];
  answers[name] = { opening, closing: b, rows: rows.map(([date, , amount]) => ({ date, amount })) };
  return b;
};

// --- A: date only on the first row of a day, balance only on the last, two-line payees, two pages
const A = [
  ["2026-04-07", ["CR", "STUDIO NORTH LTD", "INV 0041"], 145000],
  ["2026-04-07", ["VIS", "SCREWFIX DIRECT", "LEEDS"], -4899],
  ["2026-04-09", ["DD", "VODAFONE LTD"], -2800],
  ["2026-04-14", ["VIS", "TRAINLINE", "LONDON"], -6240],
  ["2026-04-20", ["VIS", "TESCO STORES 3391", "LEEDS"], -4215],
  ["2026-05-05", ["CR", "HARGREAVE & CO", "INV 0042"], 98000],
  ["2026-05-05", ["DD", "HISCOX INSURANCE"], -1950],
  ["2026-05-11", ["VIS", "ADOBE CREATIVE CLOUD"], -5698],
  ["2026-05-19", ["VIS", "GOOGLE ADS 8812"], -7500],
  ["2026-06-02", ["CR", "STUDIO NORTH LTD", "INV 0043"], 162500],
  ["2026-06-09", ["DD", "VODAFONE LTD"], -2800],
  ["2026-06-23", ["VIS", "SHELL WETHERBY", "WETHERBY"], -5130],
  ["2026-07-02", ["BP", "HMRC SELF ASSESSMENT"], -80000],
  ["2026-07-03", ["DR", "ACCOUNT FEE"], -650],
];
const groupedDays = (doc) => {
  const open = 210455;
  const close = record("grouped-days", open, A);
  let bal = open, y;
  const top = (page) => {
    L(doc, "Example Bank UK", 50, 40, 16);
    L(doc, "6 April 2026 to 5 July 2026", 50, 66);
    L(doc, "Account Number 12345678   Sort Code 01-02-03", 50, 80);
    if (page === 1) {
      L(doc, "Opening Balance", 330, 66); R(doc, gbp(open), 540, 66);
      L(doc, "Closing Balance", 330, 80); R(doc, gbp(close), 540, 80);
    }
    L(doc, "Date", 50, 120); L(doc, "Payment type and details", 110, 120);
    R(doc, "Paid out", 390, 120); R(doc, "Paid in", 465, 120); R(doc, "Balance", 540, 120);
    y = 138;
    L(doc, "BALANCE BROUGHT FORWARD", 110, y); R(doc, gbp(bal), 540, y);
    y += 14;
  };
  const foot = () => {
    L(doc, "BALANCE CARRIED FORWARD", 110, y); R(doc, gbp(bal), 540, y);
    L(doc, "Example Bank UK plc. Registered office 1 Example Street. Page total 1,234.56 is not a payment.", 50, 800, 7);
  };
  top(1);
  A.forEach(([date, desc, amt], i) => {
    if (i === 8) { foot(); doc.addPage(); top(2); }
    const first = i === 0 || i === 8 || A[i - 1][0] !== date;
    const last = i === A.length - 1 || A[i + 1][0] !== date;
    if (first) L(doc, dMonYY(date), 50, y);
    L(doc, desc[0], 110, y);
    L(doc, desc[1], 135, y);
    if (desc[2]) { y += 12; L(doc, desc[2], 135, y); }
    bal += amt;
    R(doc, gbp(amt), amt < 0 ? 390 : 465, y);
    if (last) R(doc, gbp(bal), 540, y);
    y += 14;
  });
  foot();
};
await pdf("grouped-days", groupedDays);
// The same one, which opens with the password "penny".
await pdf("locked", groupedDays, { userPassword: "penny", ownerPassword: "owner", pdfVersion: "1.7" });

// --- B: signed amounts, newest first, notes under each payee, full dates
const B = [
  ["2026-07-08", ["Studio North Ltd", "INV 0044"], 120000],
  ["2026-07-15", ["Canva Pty Ltd", "Subscription"], -1099],
  ["2026-07-21", ["Uber", "Trip to client"], -1840],
  ["2026-08-03", ["Hargreave & Co", "INV 0045"], 87500],
  ["2026-08-12", ["Amazon", "Refund"], 1599],
  ["2026-08-19", ["Ryman", "Paper and ink"], -3275],
  ["2026-09-01", ["Transfer to savings pot"], -50000],
  ["2026-09-14", ["Post Office", "Parcel to client"], -845],
  ["2026-09-28", ["Studio North Ltd", "INV 0046"], 131000],
];
await pdf("newest-first", (doc) => {
  const open = 30012;
  const close = record("newest-first", open, B);
  L(doc, "Personal Account statement", 50, 40, 16);
  L(doc, "06/07/2026 - 05/10/2026", 50, 66);
  L(doc, "Sort code: 04-00-04   Account number: 87654321", 50, 80);
  L(doc, "Date", 50, 120); L(doc, "Description", 130, 120);
  R(doc, "(GBP) Amount", 440, 120); R(doc, "(GBP) Balance", 540, 120);
  let bal = close, y = 140;
  for (const [date, desc, amt] of [...B].reverse()) {
    L(doc, slash(date), 50, y); L(doc, desc[0], 130, y);
    R(doc, (amt < 0 ? "-" : "") + gbp(amt), 440, y); R(doc, gbp(bal), 540, y);
    if (desc[1]) L(doc, desc[1], 130, y + 12);
    bal -= amt;
    y += 32;
  }
  L(doc, "Example Mobile Bank is a trading name. This is not a real bank.", 50, 800, 7);
});

// --- C: landlord account, pound signs, money in before money out, start balance row, no year on dates
const C = [
  ["2026-12-14", ["J PATEL RENT FLAT 2"], 95000],
  ["2026-12-15", ["OPENRENT LTD"], -4900],
  ["2026-12-18", ["DIRECT LINE LANDLORD INSURANCE"], -3120],
  ["2026-12-29", ["NATIONWIDE BS MORTGAGE"], -41200],
  ["2027-01-04", ["PIMLICO PLUMBERS"], -18600],
  ["2027-01-14", ["J PATEL RENT FLAT 2"], 95000],
  ["2027-01-20", ["NORTHGATE LETTINGS FEE"], -9500],
];
await pdf("new-year", (doc) => {
  const open = 50000;
  const close = record("new-year", open, C);
  L(doc, "Your Current Account", 50, 40, 16);
  L(doc, "Statement period 12 December 2026 to 11 February 2027", 50, 66);
  L(doc, "Sort code 20-00-00 Account no 11223344", 50, 80);
  L(doc, "Date", 50, 120); L(doc, "Description", 110, 120);
  R(doc, "Money in", 400, 120); R(doc, "Money out", 470, 120); R(doc, "Balance", 540, 120);
  let bal = open, y = 138;
  L(doc, dMon("2026-12-12"), 50, y); L(doc, "Start balance", 110, y); R(doc, "£" + gbp(bal), 540, y);
  for (const [date, desc, amt] of C) {
    y += 16; bal += amt;
    L(doc, dMon(date), 50, y); L(doc, desc[0], 110, y);
    R(doc, "£" + gbp(amt), amt > 0 ? 400 : 470, y); R(doc, "£" + gbp(bal), 540, y);
  }
  y += 16;
  L(doc, "11 Feb", 50, y); L(doc, "End balance", 110, y); R(doc, "£" + gbp(close), 540, y);
});

// --- D: overdrawn, OD marker, unsigned single amount column with DR/CR
const D = [
  ["2026-04-10", ["CLIENT PAYMENT ABACUS"], 40000],
  ["2026-04-13", ["TOOLSTATION"], -12550],
  ["2026-04-22", ["OVERDRAFT INTEREST"], -412],
  ["2026-04-30", ["CLIENT PAYMENT ABACUS"], 60000],
];
await pdf("overdrawn", (doc) => {
  const open = -31000;
  record("overdrawn", open, D);
  const od = (b) => gbp(b) + (b < 0 ? " OD" : "");
  L(doc, "Business Current Account", 50, 40, 16);
  L(doc, "01 April 2026 to 30 April 2026", 50, 66);
  L(doc, "Date", 50, 120); L(doc, "Details", 130, 120);
  R(doc, "Amount", 420, 120); R(doc, "Balance", 540, 120);
  let bal = open, y = 138;
  L(doc, "Balance brought forward", 130, y); R(doc, od(bal), 540, y);
  for (const [date, desc, amt] of D) {
    y += 16; bal += amt;
    L(doc, dMonYY(date), 50, y); L(doc, desc[0], 130, y);
    R(doc, gbp(amt) + (amt < 0 ? " DR" : " CR"), 420, y); R(doc, od(bal), 540, y);
  }
  y += 16;
  L(doc, "Balance carried forward", 130, y); R(doc, od(bal), 540, y);
});

// --- E: credit card. Spending is positive, payments marked CR, no running balance
const E = [
  ["2026-05-06", ["WICKES LEEDS"], -8450],
  ["2026-05-11", ["DROPBOX"], -999],
  ["2026-05-20", ["PAYMENT RECEIVED THANK YOU"], 20000],
  ["2026-05-27", ["PREMIER INN YORK"], -7900],
];
await pdf("credit-card", (doc) => {
  const open = -20000;
  const close = record("credit-card", open, E);
  L(doc, "Example Credit Card", 50, 40, 16);
  L(doc, "Statement date 2 June 2026", 50, 66);
  L(doc, "Previous balance", 330, 52); R(doc, "£" + gbp(open), 540, 52);
  L(doc, "New balance", 330, 66); R(doc, "£" + gbp(close), 540, 66);
  L(doc, "Credit limit", 330, 80); R(doc, "£5,000.00", 540, 80);
  L(doc, "Minimum payment", 330, 94); R(doc, "£25.00", 540, 94);
  L(doc, "Date", 50, 120); L(doc, "Description", 130, 120); R(doc, "Amount", 540, 120);
  let y = 138;
  for (const [date, desc, amt] of E) {
    L(doc, dMon(date), 50, y); L(doc, desc[0], 130, y);
    R(doc, "£" + gbp(amt) + (amt > 0 ? " CR" : ""), 540, y);
    y += 16;
  }
});

// --- F: same layout as C, but one printed row is missing, so the check must fail
await pdf("missing-row", (doc) => {
  L(doc, "Your Current Account", 50, 40, 16);
  L(doc, "Statement period 1 April 2026 to 30 April 2026", 50, 66);
  L(doc, "Date", 50, 120); L(doc, "Description", 110, 120);
  R(doc, "Money in", 400, 120); R(doc, "Money out", 470, 120); R(doc, "Balance", 540, 120);
  const rows = [["01 Apr", "Start balance", null, 100000], ["03 Apr", "CLIENT A", 20000, 120000], ["09 Apr", "RYMAN", -1000, 114000], ["30 Apr", "End balance", null, 114000]];
  rows.forEach(([d, t, a, b], i) => {
    const y = 138 + i * 16;
    L(doc, d, 50, y); L(doc, t, 110, y);
    if (a) R(doc, gbp(a), a > 0 ? 400 : 470, y);
    R(doc, gbp(b), 540, y);
  });
});

// --- G: no text at all, like a scan
await pdf("scan", (doc) => { doc.rect(50, 50, 400, 600).fill("#ddd"); });

writeFileSync("samples/expected.json", JSON.stringify(answers, null, 1));
