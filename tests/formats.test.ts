import { expect, test } from "vitest";
import { arrange, guess, NeedsColumns, toCsv, wrongWith } from "../src/core/columns";
import { parseCsv } from "../src/core/csv";
import { EITHER_WAY, parseBankFile } from "../src/core/formats";
import { parseLedger, tableOf } from "../src/core/ledger";

const short = (s: ReturnType<typeof parseBankFile>) => s!.rows.map((r) => [r.date, r.description, r.amount]);

test("OFX, in the old form without closing tags and in the new one", () => {
  const old = "OFXHEADER:100\nDATA:OFXSGML\n\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>GBP<BANKACCTFROM><BANKID>010203<ACCTID>01020312345678<ACCTTYPE>CHECKING</BANKACCTFROM><BANKTRANLIST><DTSTART>20260401<DTEND>20260430\n<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260403120000<TRNAMT>-12.50<FITID>1<NAME>SHELL &amp; CO<MEMO>LEEDS</STMTTRN>\n<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20260407<TRNAMT>1450.00<FITID>2<NAME>STUDIO NORTH</STMTTRN></BANKTRANLIST><LEDGERBAL><BALAMT>3000.10<DTASOF>20260430</LEDGERBAL><AVAILBAL><BALAMT>1.00<DTASOF>20260430</AVAILBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>";
  const s = parseBankFile(old, "a.ofx")!;
  expect(short(s)).toEqual([["2026-04-03", "SHELL & CO LEEDS", -1250], ["2026-04-07", "STUDIO NORTH", 145000]]);
  expect([s.closing, s.account, s.check.status]).toEqual([300010, "ending 5678", "unchecked"]);
  const neu = `<?xml version="1.0"?><?OFX OFXHEADER="200"?><OFX><CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS><CURDEF>GBP</CURDEF><BANKTRANLIST><STMTTRN><DTPOSTED>20260403</DTPOSTED><TRNAMT>-5</TRNAMT><NAME>A</NAME></STMTTRN></BANKTRANLIST></CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1></OFX>`;
  expect(short(parseBankFile(neu, "b.ofx"))).toEqual([["2026-04-03", "A", -500]]);
  expect(() => parseBankFile(old.replace("GBP", "EUR"), "a.ofx")).toThrow(/not in pounds/);
});

test("QIF, whose dates can be written either way round", () => {
  const qif = (a: string, b: string) => `!Type:Bank\nD${a}\nT-48.99\nPScrewfix\n^\nD${b}\nT1,450.00\nPStudio North\nN000123\n^\n`;
  expect(short(parseBankFile(qif("03/04/2026", "17/04'26"), "a.qif"))).toEqual([["2026-04-03", "Screwfix", -4899], ["2026-04-17", "Studio North cheque 000123", 145000]]);
  expect(short(parseBankFile(qif("04/03/2026", "04/17/2026"), "a.qif")).map((r) => r[0])).toEqual(["2026-04-03", "2026-04-17"]);
  expect(() => parseBankFile(qif("13/04/2026", "04/17/2026"), "a.qif")).toThrow(/none can be trusted/);
});

test("MT940, proven by the balances at both ends", () => {
  const mt = ":20:REF1\r\n:25:01020312345678\r\n:28C:1/1\r\n:60F:C260401GBP100,00\r\n:61:2604030403D12,50NTRFNONREF//X\r\n:86:SHELL WETHERBY\r\nCARD 1234\r\n:61:2604070407C50,NMSCNONREF\r\n:86:STUDIO NORTH\r\n:62F:C260430GBP137,50\r\n-";
  const s = parseBankFile(mt, "a.sta")!;
  expect(short(s)).toEqual([["2026-04-03", "SHELL WETHERBY CARD 1234", -1250], ["2026-04-07", "STUDIO NORTH", 5000]]);
  expect([s.opening, s.closing, s.check.status]).toEqual([10000, 13750, "matched"]);
  expect(parseBankFile(mt.replace("D12,50", "D21,50"), "a.sta")!.check.status).toBe("mismatch");
});

test("CAMT.053, with the name of the other party and pending lines left out", () => {
  const bal = (code: string, n: string) => `<Bal><Tp><CdOrPrtry><Cd>${code}</Cd></CdOrPrtry></Tp><Amt Ccy="GBP">${n}</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2026-04-30</Dt></Dt></Bal>`;
  const line = (n: string, way: string, party: string, state = "BOOK") => `<Ntry><Amt Ccy="GBP">${n}</Amt><CdtDbtInd>${way}</CdtDbtInd><Sts>${state}</Sts><BookgDt><Dt>2026-04-07</Dt></BookgDt><NtryDtls><TxDtls><RltdPties><Dbtr><Nm>${way === "CRDT" ? party : "Me"}</Nm></Dbtr><Cdtr><Nm>${way === "CRDT" ? "Me" : party}</Nm></Cdtr></RltdPties></TxDtls></NtryDtls></Ntry>`;
  const s = parseBankFile(`<?xml version="1.0"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt><Stmt><Acct><Id><IBAN>GB00TEST01020312345678</IBAN></Id></Acct>${bal("OPBD", "100.00")}${bal("CLBD", "137.50")}${line("50.00", "CRDT", "Studio North")}${line("12.50", "DBIT", "Shell &amp; Co")}${line("9.00", "DBIT", "Later", "PDNG")}</Stmt></BkToCstmrStmt></Document>`, "a.xml")!;
  expect(short(s)).toEqual([["2026-04-07", "Studio North", 5000], ["2026-04-07", "Shell & Co", -1250]]);
  expect([s.opening, s.closing, s.check.status]).toEqual([10000, 13750, "matched"]);
});

test("anything else is left for the table readers", () => {
  expect(parseBankFile("Date,Description,Amount\n01/05/2026,A,1.00\n", "a.csv")).toBeNull();
});

const ODD = "Buchung\tWer\tHaben\tSoll\tStand\n01/05/2026\tOak Ltd\t100.00\t\t600.00\n30/05/2026\tShop\t\t20.00\t580.00\n";
test("a table with unknown headings is handed to the person, with a first guess", () => {
  let table: string[][] = [];
  try { parseCsv(ODD, "odd.csv"); } catch (err) { expect(err).toBeInstanceOf(NeedsColumns); table = (err as NeedsColumns).table; }
  expect(table[0]).toEqual(["Buchung", "Wer", "Haben", "Soll", "Stand"]);
  const c = { ...guess(table), into: 2, out: 3, amount: -1, balance: 4 };
  expect([c.head, c.date, c.words, wrongWith(c), wrongWith({ ...c, balance: 0 })]).toEqual([0, 0, 1, null, "One column is chosen twice."]);
  const s = parseCsv(toCsv(arrange(table, c)), "odd.csv");
  expect([short(s), s.closing, s.check.status]).toEqual([[["2026-05-01", "Oak Ltd", 10000], ["2026-05-30", "Shop", -2000]], 58000, "matched"]);
  expect(parseCsv(toCsv(arrange(table, { ...c, flip: true, balance: -1 })), "odd.csv").rows[0]!.amount).toBe(-10000);
  expect(() => parseLedger(tableOf(ODD), "odd.csv")).toThrow(NeedsColumns);
  expect(parseLedger(arrange(table, c), "odd.csv")[0]!.rows.map((r) => r.amount)).toEqual([10000, -2000]);
});

test("dates with the month first can be turned round by the person", () => {
  const c = guess([["When", "Who", "How much"], ["05/01/2026", "A shop", "-1.50"], ["05/30/2026", "B shop", "2.50"]]);
  expect([c.monthFirst, c.amount, c.words]).toEqual([true, 2, 1]);
  expect(arrange([["x", "y", "z"], ["05/30/2026", "B", "2.50"]], c)[1]![0]).toBe("30/05/2026");
});

test("rows pasted from a spreadsheet have tabs, and some banks use semicolons", () => {
  for (const mark of ["\t", ";"]) expect(short(parseCsv(["Date,Description,Amount", "01/05/2026,Smith & Co,-1.00", "02/05/2026,B,2.00"].map((l) => l.replaceAll(",", mark)).join("\n"), "p.csv"))).toEqual([["2026-05-01", "Smith & Co", -100], ["2026-05-02", "B", 200]]);
});

test("a bank that lists its days newest first, by value date or with quiet days still adds up", () => {
  const day = (d: string, from: string, to: string, ...lines: string[]) => [":20:R", ":25:01020312345678", `:60F:C${d}GBP${from}`, ...lines, `:62F:C${d}GBP${to}`].join("\r\n");
  const mt = [day("261104", "80,00", "80,00"), day("261102", "90,00", "80,00", ":61:2611021102D10,00NTRF//B"), day("261101", "100,00", "90,00", ":61:2611051101D4,00NTRF//A", ":61:2610311101D6,00NTRF//A")].join("\r\n");
  const s = parseBankFile(mt, "a.sta")!;
  expect([s.opening, s.closing, s.check.status, s.rows.map((r) => r.date)]).toEqual([10000, 8000, "matched", ["2026-11-01", "2026-11-01", "2026-11-02"]]);
  const bal = (code: string, n: string, d: string) => `<Bal><Tp><CdOrPrtry><Cd>${code}</Cd></CdOrPrtry></Tp><Amt Ccy="GBP">${n}</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>${d}</Dt></Dt></Bal>`;
  const part = (d: string, from: string, to: string, n = "", way = "CRDT") => `<Stmt><Acct><Id><IBAN>GB00TEST01020312345678</IBAN></Id></Acct>${bal("OPBD", from, d)}${bal("CLBD", to, d)}${n && `<Ntry><Amt Ccy="GBP">${n}</Amt><CdtDbtInd>${way}</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>${d}</Dt></BookgDt></Ntry>`}</Stmt>`;
  const c = parseBankFile(`<Document><BkToCstmrStmt>${part("2026-11-02", "100.00", "150.00", "50.00")}${part("2026-11-03", "150.00", "150.00")}${part("2026-11-04", "150.00", "140.00", "10.00", "DBIT")}${part("2026-11-05", "140.00", "140.00")}</BkToCstmrStmt></Document>`, "a.xml")!;
  expect([c.opening, c.closing, c.check.status]).toEqual([10000, 14000, "matched"]);
});

test("balances that belong to another day, and accounts that belong apart, are not mixed in", () => {
  const ofx = (asOf: string) => `<OFX><STMTRS><CURDEF>GBP<BANKTRANLIST><DTSTART>20261101<DTEND>20261130<STMTTRN><DTPOSTED>20261103<TRNAMT>-5<NAME>A</STMTTRN></BANKTRANLIST><LEDGERBAL><BALAMT>999.00<DTASOF>${asOf}</LEDGERBAL></STMTRS></OFX>`;
  expect([parseBankFile(ofx("20261130"), "a.ofx")!.closing, parseBankFile(ofx("20261227"), "a.ofx")!.closing]).toEqual([99900, null]);
  const qif = "!Type:Bank\nD13/11/2026\nT100.00\nPOpening Balance\nL[Current]\n^\nD14/11/2026\nT-5.00\nPShop\n^\n", q = parseBankFile(qif, "a.qif")!;
  expect([q.opening, short(q)]).toEqual([10000, [["2026-11-14", "Shop", -500]]]);
  expect(() => parseBankFile(qif + qif, "a.qif")).toThrow(/more than one account/);
});

test("amounts with a comma before the pence", () => {
  const s = parseCsv("Date;Description;Amount;Balance\n01/11/2026;A;-12,50;1.087,50\n02/11/2026;B;-1.010,00;77,50\n", "a.csv");
  expect([short(s).map((r) => r[2]), s.closing, s.check.status]).toEqual([[-1250, -101000], 7750, "matched"]);
  expect(parseCsv('Date,Description,Amount\n13/11/2026,A,"-12,50"\n', "a.csv").rows[0]!.amount).toBe(-1250);
  expect(() => parseCsv('Date,Description,Amount\n13/11/2026,A,"-12,50"\n14/11/2026,B,-1.20\n', "a.csv")).toThrow(/none can be trusted/);
  expect(parseLedger(tableOf("Date;Description;Amount\n13/11/2026;A;-1.012,50\n"), "b.csv")[0]!.rows[0]!.amount).toBe(-101250);
});

test("a charge inside a CAMT entry does not turn it round, and QIF dates that could be either are said", () => {
  const xml = `<Document><BkToCstmrStmt><Stmt><Acct><Id><IBAN>GB00TEST01020312345678</IBAN></Id></Acct><Ntry><Amt Ccy="GBP">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>2026-11-03</Dt></BookgDt><Chrgs><Amt Ccy="GBP">1.00</Amt><CdtDbtInd>DBIT</CdtDbtInd></Chrgs><AddtlNtryInf>OAK</AddtlNtryInf></Ntry></Stmt></BkToCstmrStmt></Document>`;
  expect(parseBankFile(xml, "a.xml")!.rows[0]!.amount).toBe(10000);
  const qif = "!Type:Bank\nD11/02/2026\nT-5.00\nPShop\n^\n";
  expect([parseBankFile(qif, "a.qif")!.notes, parseBankFile(qif, "a.qif", true)!.rows[0]!.date]).toEqual([[EITHER_WAY], "2026-11-02"]);
});
