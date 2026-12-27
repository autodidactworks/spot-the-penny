import { strToU8, zipSync } from "fflate";
import { expect, test } from "vitest";
import { decodeText, splitCsv } from "../src/core/csv";
import { figure, parseLedger, parseSheets, tableOf } from "../src/core/ledger";
import { readXlsx } from "../src/core/xlsx";

const read = (...lines: string[]) => parseLedger(splitCsv(lines.join("\n")), "books.csv");

// Invented files in the shape the reports have. No real export has been tried yet: see README.
test("a Xero account transactions report: title, account heading, opening and closing balance", () => {
  const [a, ...rest] = read("Account Transactions", "Harlow Joinery", "For the period 1 November 2026 to 30 November 2026", "", "Date,Source,Description,Reference,Debit,Credit,Running Balance,Gross,VAT",
    "Business Bank Account", "Opening Balance,,,,1000.00,,1000.00,,", '02 Nov 2026,Receive Money,Oakfield Ltd,INV-109,"1,200.00",,"2,200.00","1,200.00",200.00', "03 Nov 2026,Spend Money,Shell,,,62.40,2137.60,-62.40,-10.40",
    'Total Business Bank Account,,,,"1,200.00",62.40,2137.60,,', "Closing Balance,,,,2137.60,,2137.60,,");
  expect(rest).toEqual([]);
  expect(a).toMatchObject({ account: "Business Bank Account", opening: 100000, closing: 213760, notes: [] });
  expect(a!.rows).toEqual([{ date: "2026-11-02", description: "Oakfield Ltd INV-109", amount: 120000, balance: 220000 }, { date: "2026-11-03", description: "Shell", amount: -6240, balance: 213760 }]);
});

test("a QuickBooks transaction detail report: amounts with a sign, a beginning balance and more than one account", () => {
  const all = read("Harlow Joinery,,,,,,,", "Transaction Detail by Account,,,,,,,", "November 2026,,,,,,,", ",Date,Transaction Type,Num,Name,Memo/Description,Split,Amount,Balance",
    "Barclays Current,,,,,,,,", "Beginning Balance,,,,,,,,500.00", ",02/11/2026,Deposit,109,Oakfield Ltd,,Sales,1200.00,1700.00", ",13/11/2026,Expense,,Shell,Diesel,Fuel,-62.40,1637.60", "Total for Barclays Current,,,,,,,1137.60,",
    "Savings,,,,,,,,", ",20/11/2026,Transfer,,,To savings,Barclays Current,10.00,10.00", "Total for Savings,,,,,,,10.00,", '"Thursday, 3 December 2026 10:14 GMT",,,,,,,,');
  expect(all.map((l) => [l.account, l.opening, l.closing, l.rows.length])).toEqual([["Barclays Current", 50000, 163760, 2], ["Savings", 0, 1000, 1]]);
  expect(all[0]!.rows[1]).toEqual({ date: "2026-11-13", description: "Shell Diesel", amount: -6240, balance: 163760 });
});

test("dates: one day above 12 settles the whole file, and a file with both ways round is refused", () => {
  const head = "Date,Description,Amount";
  expect(read(head, "11/02/2026,A,1.00", "11/13/2026,B,1.00")[0]!.rows.map((r) => r.date)).toEqual(["2026-11-02", "2026-11-13"]);
  expect(read(head, "02/11/2026,A,1.00")[0]!.rows[0]!.date).toBe("2026-11-02");
  expect(() => read(head, "13/11/2026,A,1.00", "11/13/2026,B,1.00")).toThrow(/day first/);
});

test("newest first, with a running balance, is turned round", () => {
  const [l] = read("Date,Description,Spent,Received,Balance", "03/11/2026,C,5.00,,145.00", "02/11/2026,B,,50.00,150.00", "02/11/2026,A,10.00,,100.00");
  expect(l).toMatchObject({ opening: 11000, closing: 14500 });
  expect(l!.rows.map((r) => r.amount)).toEqual([-1000, 5000, -500]);
});

test("lines that cannot be read stop the file, and lines without a date are pointed out", () => {
  expect(() => read("Date,Description,Amount", "02/11/2026,A,1.00", "02/11/2026,B,abc")).toThrow(/One line has .* line 3/);
  expect(() => read("Date,Description,Amount", "31/02/2026,A,1.00")).toThrow(/could not be read/);
  expect(() => read("Date,Description,Amount", "02/11/2026,A,$1.00")).toThrow(/Only pounds/);
  expect(() => read("Name,Town", "A,B")).toThrow(/No headings/);
  expect(() => read("Date,Description,Amount", "Total,,5.00")).toThrow(/no entries/);
  expect(read("Date,Description,Amount", "02/11/2026,A,1.00", ",Part of it,3.00")[0]!.notes[0]).toMatch(/One|1 line/);
});

test.each([["12.5", 1250], ["(1,200.00)", -120000], ["-£3.10", -310], ["£-3.10", -310], ["3.10 CR", -310], ["0", 0], ["", null], ["-", null], ["1,20.00", undefined], ["abc", undefined], [".5", 50]])("figure %s", (t, want) => expect(figure(t)).toBe(want));

const book = (sheet: string, extra: Record<string, string> = {}) =>
  zipSync(Object.fromEntries(Object.entries({ "xl/workbook.xml": "<workbook/>", "xl/styles.xml": '<styleSheet><numFmts><numFmt numFmtId="170" formatCode="dd\\ mmm\\ yyyy"/><numFmt numFmtId="171" formatCode="#,##0.00;[Red]-#,##0.00"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="170"/><xf numFmtId="171"/><xf numFmtId="14"/></cellXfs></styleSheet>', "xl/sharedStrings.xml": "<sst><si><t>Date</t></si><si><r><t>Descrip</t></r><r><t>tion</t></r></si><si><t>Smith &amp; Sons</t></si></sst>", "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${sheet}</sheetData></worksheet>`, ...extra }).map(([k, v]) => [k, strToU8(v)])));

test("Excel: shared and inline text, dates by their format, gaps between cells, and sums not worked out", () => {
  const [t] = readXlsx(book('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="D1" t="inlineStr"><is><t>Amount</t></is></c></row><row r="3"><c r="A3" s="1"><v>46328</v></c><c r="B3" t="s"><v>2</v></c><c r="C3"/><c r="D3" s="2"><v>-12.340000000000002</v></c></row><row r="4"><c r="A4" t="str"><v>Total</v></c><c r="D4"><f>SUM(D3)</f><v>0</v></c></row>'));
  expect(t).toEqual([["Date", "Description", "", "Amount"], ["2026-11-02", "Smith & Sons", "", "-12.34"], ["Total", "", "", ""]]);
  expect(parseLedger(t!, "a.xlsx")[0]!.rows).toEqual([{ date: "2026-11-02", description: "Smith & Sons", amount: -1234, balance: null }]);
});

test("Excel files that cannot be read say why", () => {
  expect(() => readXlsx(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).toThrow(/old Excel/);
  expect(() => readXlsx(strToU8("hello"))).toThrow(/damaged/);
  expect(() => readXlsx(book(""))).toThrow(/nothing on any sheet/);
});

test("a payee called Total Something is an entry and not a total", () => {
  const [l] = read("Date,Source,Description,Debit,Credit,Running Balance", "Opening Balance,,,1000.00,,1000.00", "03 Nov 2026,Spend Money,Total Gas & Power,,62.40,937.60", "Total,,,0.00,62.40,937.60", "Closing Balance,,,937.60,,937.60");
  expect(l).toMatchObject({ opening: 100000, closing: 93760, rows: [{ description: "Total Gas & Power", amount: -6240 }] });
});

test("a month with only its two balances, and a month with one entry", () => {
  const [none] = read("Date,Description,Debit,Credit,Running Balance", "Opening Balance,,50.00,,50.00", "Closing Balance,,50.00,,50.00");
  expect(none).toMatchObject({ opening: 5000, closing: 5000, rows: [] });
  expect(read("Date,Description,Amount,Balance", "02/11/2026,A,10.00,110.00")[0]).toMatchObject({ opening: 10000, closing: 11000 });
});

test("one list with an Account column gives each account, and the whole list as well", () => {
  const all = read("Date,Account,Description,Amount", "02/11/2026,Barclays,A,1.00", "03/11/2026,Amex,B,2.00", "14/11/2026,Barclays,C,3.00");
  expect(all.map((l) => [l.account, l.rows.length])).toEqual([["Barclays", 2], ["Amex", 1], ["All accounts in the file", 3]]);
});

test("dates that can be read both ways are offered both ways, the UK way first", () => {
  const all = read("Date,Description,Amount", "11/02/2026,A,1.00", "11/09/2026,B,1.00");
  expect(all.map((l) => l.rows.map((r) => r.date))).toEqual([["2026-02-11", "2026-09-11"], ["2026-11-02", "2026-11-09"]]);
});

test("tabs, semicolons and two-byte text", () => {
  for (const c of ["\t", ";"]) expect(parseLedger(tableOf(["Date", "Description", "Amount"].join(c) + "\n" + ["14/11/2026", "Smith, J", "1.00"].join(c)), "a.csv")[0]!.rows[0]!.description).toBe("Smith, J");
  const two = (t: string) => Uint8Array.from([...t].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8]));
  expect(decodeText(two("Date,Description é"))).toBe("Date,Description é");
  expect(decodeText(Uint8Array.from([0xff, 0xfe, ...two("Date")]))).toBe("Date");
});

test("a wrapped memo does not start another account, and a page of notes in front is passed over", () => {
  expect(read("Account,Date,Memo,Amount", "Barclays,,,", ",14/11/2026,A,1.00", ",,and more words,", ",15/11/2026,B,1.00")).toHaveLength(1);
  expect(parseSheets([[["Export tips"], ["Read me"]], [["Date", "Amount"], ["14/11/2026", "1.00"]]], "a.xlsx")[0]!.rows).toHaveLength(1);
});

test("words about balances inside an entry do not cut the account in two", () => {
  const all = read("Date,Transaction Type,Num,Name,Memo/Description,Split,Amount,Balance", "Barclays,,,,,,,", "05/01/2026,Expense,,Shell,,Fuel,-10.00,-10.00", "13/01/2026,Deposit,,Owner,Money put in,Opening Balance Equity,500.00,490.00", "14/01/2026,Transfer,,,Closing balance of old account,Savings,50.00,540.00");
  expect(all.map((l) => l.rows.map((r) => r.amount))).toEqual([[-1000, 50000, 5000]]);
});

test("amounts without a sign, with a column that says which way they go", () => {
  const dc = read("No,Type,Date,Ref,Details,Amount,Debit/Credit", "4,BR,12/11/2026,R1,Oak Ltd,500.00,D", "5,BP,13/11/2026,CH1,Shell,62.40,C")[0]!;
  expect(dc.rows.map((r) => r.amount)).toEqual([50000, -6240]);
  expect(read("Type,Date,Details,Value", "BR,12/11/2026,Oak Ltd,500.00", "BP,13/11/2026,Shell,62.40")[0]!.rows.map((r) => r.amount)).toEqual([50000, -6240]);
  expect(read("Type,Date,Details,Amount", "Invoice,12/11/2026,Oak Ltd,500.00", "Expense,13/11/2026,Shell,-62.40")[0]!.rows.map((r) => r.amount)).toEqual([50000, -6240]);
});

test("lines without an amount and lines in another currency are said, and 1.234 is not guessed", () => {
  const [a] = read("Date,Payee,Currency,Amount", "13/11/2026,Oak,GBP,12.50", "14/11/2026,Pine,GBP,", "15/11/2026,Elm,EUR,20.00");
  expect(a!.rows).toHaveLength(1);
  expect(a!.notes).toEqual([expect.stringMatching(/^One line has a date and no amount/), expect.stringMatching(/^One entry in another currency/)]);
  expect([figure("1.234"), figure("12.5"), figure("12.500000"), figure("1,234")]).toEqual([undefined, 1250, 1250, 123400]);
});

test("the amount with tax, the amount in pounds and a cancelled line", () => {
  for (const heads of ["Net Amount,Tax Amount,Gross", "Net Amount,VAT,Gross Amount", "Net Amount,VAT Amount,Total", "Amount,VAT,Total", "Net,VAT,Amount"])
    expect(read(`Date,Details,${heads}`, "13/11/2026,Screwfix,-100.00,-20.00,-120.00")[0]!.rows[0]!.amount).toBe(-12000);
  const [x] = read("Date,Payee,Currency,Debit (Source),Credit (Source),Debit (GBP),Credit (GBP)", "13/11/2026,Rent Co,EUR,,350.00,,300.00");
  expect([x!.rows[0]!.amount, x!.notes]).toEqual([-30000, []]);
  expect(read("Date,Num,Payee,Memo,Amount", "13/11/2026,100,Oak,,5.00", "14/11/2026,101,Bob,VOID,")[0]!.notes).toEqual([]);
});
