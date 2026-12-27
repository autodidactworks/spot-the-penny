import { describe, expect, test } from "vitest";
import { parseStatement } from "../src/core/parse";
import type { Page } from "../src/core/types";

/** Pages drawn in code, copying how UK banks set out a statement. Every name and figure is invented. */
type Bit = [x: number, text: string, side?: "r"];
const WIDTH = 4.4;
const draw = (lines: [number, ...Bit[]][]): Page =>
  lines.flatMap(([y, ...bits]) =>
    bits.map(([x, text, side]) => (side ? { text, x: x - text.length * WIDTH, right: x, y } : { text, x, right: x + text.length * WIDTH, y })),
  );
const read = (...pages: Page[]) => parseStatement(pages, "x.pdf");
const short = (s: ReturnType<typeof read>) => s.rows.map((r) => [r.date, r.amount, r.description]);

describe("how UK banks set out their statements", () => {
  test("headings joined by the PDF, figures on the last line of each payment (NatWest, RBS, Ulster)", () => {
    const s = read(draw([
      [40, [336, "Period Covered"], [444, "13 DEC 2025 to 12 JAN 2026"]],
      [52, [336, "Previous Balance"], [534, "£250.44", "r"]],
      [64, [336, "New Balance"], [534, "£197.82", "r"]],
      [100, [60, "Date"], [111, "Description"], [358, "Paid In(£) Withdrawn(£)"], [478, "Balance(£)"]],
      [112, [58, "13 DEC 2025"], [111, "BROUGHT FORWARD"], [519, "250.44", "r"]],
      [124, [111, "Standing Order OAK LETTINGS"], [451, "100.00", "r"], [519, "150.44", "r"]],
      [136, [58, "14 DEC"], [111, "Card Transaction 1000 13DEC25 C GREENGROCER"]],
      [146, [111, "LEEDS GB"], [451, "27.62", "r"], [519, "122.82", "r"]],
      [158, [111, "Card Transaction 1000 12DEC25 C BAKER 72"]],
      [168, [111, "YORK GB"], [451, "25.00", "r"], [519, "97.82", "r"]],
      [180, [58, "05 JAN"], [111, "Automated Credit F SMITHSON"]],
      [190, [111, "INVOICE 12"], [394, "100.00", "r"], [519, "197.82", "r"]],
    ]));
    expect(short(s)).toEqual([
      ["2025-12-13", -10000, "Standing Order OAK LETTINGS"],
      ["2025-12-14", -2762, "Card Transaction 1000 13DEC25 C GREENGROCER LEEDS GB"],
      ["2025-12-14", -2500, "Card Transaction 1000 12DEC25 C BAKER 72 YORK GB"],
      ["2026-01-05", 10000, "Automated Credit F SMITHSON INVOICE 12"],
    ]);
    expect(s.check.status).toBe("matched");
  });

  test("full stops after figures and dates, and a balance given for the first and last day (Lloyds, Halifax)", () => {
    const s = read(draw([
      [30, [57, "(Address last updated 18 Oct 2019)"]],
      [40, [317, "01 December 2025 to 25 December 2025."]],
      [50, [304, "Balance on 01 December 2025."], [538, "£50.00.", "r"]],
      [60, [304, "Balance on 25 December 2025."], [538, "£520.87.", "r"]],
      [90, [57, "Date."], [122, "Description."], [271, "Type."], [323, "Money In (£)."], [393, "Money Out (£)."], [490, "Balance (£)."]],
      [102, [57, "01 Dec 25."], [122, "MILL RECRUITMENT."], [271, "BGC."], [375, "520.87.", "r"], [538, "570.87.", "r"]],
      [114, [57, "04 Dec 25."], [122, "CORNER SHOP."], [271, "DEB."], [453, "50.00.", "r"], [538, "520.87.", "r"]],
      [126, [57, "Transaction types"]],
      [136, [59, "BGC"], [86, "Bank Giro Credit."], [303, "DEB"], [329, "Debit Card"]],
    ]));
    expect(s.rows.map((r) => [r.date, r.amount])).toEqual([["2025-12-01", 52087], ["2025-12-04", -5000]]);
    expect(s.rows[1]!.description).not.toContain("Bank Giro");
    expect(s.check.status).toBe("matched");
  });

  test("a heading over two lines, and later pages with no heading (Starling)", () => {
    const s = read(
      draw([
        [30, [313, "Opening Balance"], [557, "£100.00", "r"]],
        [42, [313, "Closing Balance"], [557, "£65.00", "r"]],
        [90, [519, "END OF DAY"]],
        [100, [30, "DATE"], [93, "TYPE"], [191, "TRANSACTION"], [436, "IN"], [484, "OUT"], [528, "ACCOUNT"]],
        [109, [528, "BALANCE"]],
        [120, [93, "OPENING BALANCE"], [565, "£100.00", "r"]],
        [132, [30, "03/10/2025"], [93, "FASTER PAYMENT"], [191, "Elm Nursery"], [501, "£60.00", "r"], [565, "£40.00", "r"]],
        [144, [30, "31/10/2025"], [93, "ONLINE PAYMENT"], [191, "Bella"], [501, "£14.00", "r"]],
      ]),
      draw([
        [30, [387, "24hr Customer Service: 0207 000 0000"]],
        [130, [30, "31/10/2025"], [93, "FASTER PAYMENT"], [191, "K Oak"], [444, "£49.00", "r"], [565, "£75.00", "r"]],
        [142, [30, "01/11/2025"], [93, "ONLINE PAYMENT"], [191, "Paper shop"], [501, "£10.00", "r"], [565, "£65.00", "r"]],
      ]),
    );
    expect(s.rows.map((r) => r.amount)).toEqual([-6000, -1400, 4900, -1000]);
    expect(s.check.status).toBe("matched");
  });

  test("words and figures broken by stray spaces, and a note that looks like a date (HSBC)", () => {
    const s = read(draw([
      [30, [376, "Ope ning Balance"], [566, "235.1 5", "r"]],
      [42, [376, "Clos ing Balance"], [562, "238.75", "r"]],
      [54, [68, "1 August to 30 August 2025"]],
      [90, [69, "Date"], [133, "Pay m e nt t y pe and de t ails"], [373, "Paid out"], [461, "Paid in"], [536, "Balance"]],
      [100, [69, "31 Jul 25"], [156, "BALANCE BROUGHT FORWARD"], [329, "."], [566, "235.15", "r"]],
      [112, [69, "06 Aug 25"], [129, "BP"], [156, "Parish Clerk"]],
      [122, [156, "BACS PAYMENT"], [406, "16.40", "r"], [566, "218.75", "r"]],
      [134, [69, "30 Aug 25"], [129, "CR"], [156, "CONE M & T"]],
      [144, [156, "1st sept hut hire"], [488, "20.00", "r"], [566, "238.75", "r"]],
    ]));
    expect(short(s)).toEqual([
      ["2025-08-06", -1640, "BP Parish Clerk BACS PAYMENT"],
      ["2025-08-30", 2000, "CR CONE M & T 1st sept hut hire"],
    ]);
    expect(s.check.status).toBe("matched");
  });

  test("signs after the figure (Co-operative Bank)", () => {
    const s = read(draw([
      [90, [71, "Date"], [109, "Transaction"], [304, "Money in"], [395, "Money out"], [502, "Balance"]],
      [102, [58, "25/11/2025"], [109, "BROUGHT FORWARD"], [537, "£2.61+", "r"]],
      [114, [58, "30/11/2025"], [109, "CASH MACHINE"], [441, "£70.00", "r"], [537, "£67.39-", "r"]],
      [126, [58, "01/12/2025"], [109, "J OAK"], [344, "£80.00", "r"], [537, "£12.61+", "r"]],
    ]));
    expect(s.rows.map((r) => r.balance)).toEqual([-6739, 1261]);
    expect(s.check.status).toBe("matched");
  });

  test("the day's date printed once, days without a year, and a page number beside the list (Barclays)", () => {
    const s = read(draw([
      [30, [360, "30 Sep 2025"]],
      [42, [447, "01 - 30 Sep 2025"]],
      [54, [444, "Start balance"], [578, "£200.00", "r"]],
      [66, [444, "End balance"], [578, "£139.32", "r"]],
      [90, [50, "Date"], [88, "Description"], [263, "Money out"], [324, "Money in"], [391, "Balance"]],
      [102, [50, "01 Sep"], [88, "Start Balance"], [428, "200.00", "r"]],
      [114, [50, "19 Sep"], [107, "Card Payment to Milliner's On"], [314, "38.18", "r"], [428, "161.82", "r"]],
      [124, [107, "18 Sep"], [428, "161.82", "r"]],
      [136, [31, "1 of 2"]],
      [142, [107, "Card Payment to Baker On 19 Sep"], [314, "22.50", "r"], [428, "139.32", "r"], [442, "Your deposit is eligible for"]],
    ]));
    expect(short(s)).toEqual([
      ["2025-09-19", -3818, "Card Payment to Milliner's On 18 Sep"],
      ["2025-09-19", -2250, "Card Payment to Baker On 19 Sep"],
    ]);
    expect(s.check.status).toBe("matched");
  });

  test("reversed payments listed again without a balance are left out (Revolut)", () => {
    const s = read(draw([
      [30, [40, "Account transactions from 1 April 2026 to 30 April 2026"]],
      [40, [40, "Product"], [150, "Opening balance"], [260, "Money out"], [350, "Money in"], [480, "Closing balance"]],
      [52, [40, "Account"], [216, "£60.00", "r"], [300, "£40.00", "r"], [390, "£0.00", "r"], [548, "£20.00", "r"]],
      [90, [40, "Date"], [125, "Description"], [335, "Money out"], [417, "Money in"], [520, "Balance"]],
      [102, [40, "3 Apr 2026"], [125, "Exchanged to USD"], [370, "£40.00", "r"], [557, "£20.00", "r"]],
      [130, [40, "Reverted from 1 April 2026 to 30 April 2026"]],
      [142, [40, "Start date"], [125, "Description"], [335, "Money out"], [417, "Money in"]],
      [154, [40, "4 Apr 2026"], [125, "Hill Insurance"], [370, "£71.87", "r"]],
    ]));
    expect(s.rows.map((r) => r.amount)).toEqual([-4000]);
    expect([s.opening, s.closing, s.check.status]).toEqual([6000, 2000, "matched"]);
  });

  test("a card statement with two dates, months first and CR on the next line (American Express)", () => {
    const s = read(draw([
      [30, [40, "American Express"], [300, "Statement Period From 11 April to 10 May 2026"]],
      [42, [40, "Previous Balance"], [200, "£40.00", "r"]],
      [54, [40, "New Balance"], [200, "£33.43", "r"]],
      [90, [14, "Transaction"], [70, "Process"]],
      [98, [14, "Date"], [70, "Date"], [101, "Transaction Details"], [352, "Foreign Spend"], [490, "Amount £"]],
      [110, [14, "Apr30"], [58, "Apr30"], [101, "PAYMENT RECEIVED - THANK YOU"], [533, "40.00", "r"]],
      [118, [520, "CR"]],
      [130, [14, "Apr11"], [58, "Apr12"], [101, "HILL MOTORS LIMITED"], [533, "9.43", "r"]],
      [140, [101, "LEEDS"]],
      [152, [14, "May3"], [58, "May4"], [101, "OAK LODGE"], [533, "24.00", "r"]],
    ]));
    expect(short(s)).toEqual([
      ["2026-04-30", 4000, "PAYMENT RECEIVED - THANK YOU"],
      ["2026-04-11", -943, "HILL MOTORS LIMITED LEEDS"],
      ["2026-05-03", -2400, "OAK LODGE"],
    ]);
    expect([s.opening, s.closing, s.check.status]).toEqual([-4000, -3343, "matched"]);
  });
});

describe("traps", () => {
  const table: [number, ...Bit[]] = [90, [50, "Date"], [110, "Description"], [300, "Money out"], [380, "Money in"], [480, "Balance"]];
  test("a shop called New Balance is a payment, not a closing balance", () => {
    const s = read(draw([
      [30, [50, "1 May 2026 to 31 May 2026"]],
      table,
      [102, [50, "1 May"], [110, "Opening balance"], [515, "200.00", "r"]],
      [114, [50, "3 May"], [110, "NEW BALANCE LONDON"], [340, "85.00", "r"], [515, "115.00", "r"]],
      [126, [50, "31 May"], [110, "Closing balance"], [515, "115.00", "r"]],
    ]));
    expect(short(s)).toEqual([["2026-05-03", -8500, "NEW BALANCE LONDON"]]);
    expect(s.check.status).toBe("matched");
  });
  test("totals under the list are not payments, but a TOTAL petrol station is", () => {
    const s = read(draw([
      table,
      [102, [50, "01/05/2026"], [110, "Opening balance"], [515, "200.00", "r"]],
      [114, [50, "03/05/2026"], [110, "TOTAL FUEL LEEDS"], [340, "50.00", "r"], [515, "150.00", "r"]],
      [126, [110, "Total debits"], [340, "50.00", "r"]],
      [138, [110, "Closing balance"], [515, "150.00", "r"]],
    ]));
    expect(s.rows.map((r) => r.amount)).toEqual([-5000]);
    expect(s.check.status).toBe("matched");
  });
  test("a statement that prints no opening balance says the first payment is unproven", () => {
    const s = read(draw([
      table,
      [102, [50, "01/05/2026"], [110, "OAK LTD"], [420, "20.00", "r"], [515, "120.00", "r"]],
      [114, [50, "03/05/2026"], [110, "RYMAN"], [340, "50.00", "r"], [515, "70.00", "r"]],
    ]));
    expect(s.notes!.join(" ")).toMatch(/first payment/);
  });
  test("plain amounts with nothing to show their direction are not called matched", () => {
    const s = read(draw([
      [90, [50, "Date"], [110, "Description"], [380, "Amount"], [480, "Balance"]],
      [102, [50, "01/05/2026"], [110, "RYMAN"], [420, "20.00", "r"], [515, "120.00", "r"]],
      [114, [50, "03/05/2026"], [110, "RYMAN"], [420, "50.00", "r"], [515, "70.00", "r"]],
    ]));
    expect(s.check.status).toBe("unchecked");
  });
  test("dates outside the statement's own period are pointed out", () => {
    const s = read(draw([
      [30, [50, "1 May 2026 to 31 May 2026"]],
      table,
      [102, [50, "01/05/2025"], [110, "OAK LTD"], [420, "20.00", "r"], [515, "120.00", "r"]],
    ]));
    expect(s.notes!.join(" ")).toMatch(/outside/);
  });
  test("euro accounts are refused by name", () => {
    expect(() => read(draw([table, [102, [50, "01/05/2026"], [110, "Cafe"], [340, "€20.00", "r"], [515, "€120.00", "r"]]]))).toThrow(/not in pounds/);
  });
});

describe("Monzo and Revolut", () => {
  const top = (title: string, label: string, balance: string, out: string, into: string): [number, ...Bit[]][] => [
    [40, [330, title]], [54, [330, "03/10/2022 - 11/11/2022"]],
    [90, [70, "Jane Example"], [330, balance]], [105, [70, "1 Sample Street"], [330, label]],
    [170, [70, "Sort code: 04-00-04"], [330, `-£${out}`]], [185, [70, "Account number: 87654321"], [330, "Total outgoings"]],
    [200, [330, `+£${into}`]], [215, [330, "Total deposits"]],
  ];
  const head = (y: number): [number, ...Bit[]] => [y, [70, "Date"], [153, "Description"], [441, "(GBP) Amount", "r"], [524, "(GBP) Balance", "r"]];
  const pay = (y: number, date: string, amount: string, balance: string, ...words: string[]): [number, ...Bit[]][] => [
    [y, [70, date], [441, amount, "r"], [524, balance, "r"]],
    ...words.map((w, i): [number, ...Bit[]] => [y + (i - (words.length - 1) / 2) * 14, [153, w]]),
  ];
  const last = pay(281, "11/11/2022", "-94.87", "990.13", "ELM HOTEL PARIS FRA", "Amount: EUR -109.40. Conversion", "rate: 1.153157.");
  const account = [
    draw([...top("Personal Account statement", "Personal Account balance", "£990.13", "114.87", "1,000.00"), head(240), ...last,
      ...pay(317, "05/10/2022", "0.00", "1,085.00", "Active card check"), ...pay(353, "05/10/2022", "-20.00", "1,085.00", "OAK RAIL", "1 STATION ROAD, YORKTOWN", "GBR")]),
    draw([...pay(47, "03/10/2022", "1,000.00", "1,105.00", "HILL STUDIO (Faster Payments)", "Reference: INV 12")]),
  ];
  const pot = (balance: string, ...rows: [number, ...Bit[]][]) => draw([...top("Pot statement", "Pot balance", balance, "0.00", "20.00"), head(240), ...rows]);

  test("a payee over several lines, set around its figures, stays with its own payment, and a card check for nothing is left out", () => {
    const s = read(...account);
    expect(short(s)).toEqual([
      ["2022-10-03", 100000, "HILL STUDIO (Faster Payments) Reference: INV 12"],
      ["2022-10-05", -2000, "OAK RAIL 1 STATION ROAD, YORKTOWN GBR"],
      ["2022-11-11", -9487, "ELM HOTEL PARIS FRA Amount: EUR -109.40. Conversion rate: 1.153157."],
    ]);
    expect([s.check.status, s.notes]).toEqual(["matched", []]);
  });
  test("pot statements at the back are left out, and it says so", () => {
    const s = read(...account, pot("£20.00", ...pay(281, "05/10/2022", "20.00", "20.00", "Deposit")));
    expect(s.rows).toHaveLength(3);
    expect(s.check.status).toBe("matched");
    expect(s.notes!.join()).toMatch(/Page 3 is about pots/);
  });
  test("a first payment that could not be read is found by the bank's own totals", () => {
    const s = read(account[0]!);
    expect([s.check.status, s.incomplete]).toEqual(["unchecked", true]);
    expect(s.notes!.join()).toMatch(/prints £1,000.00 in/);
  });
  test("a period with no payments says so, even when a pot has some", () => {
    const none = draw([...top("Personal Account statement", "Personal Account balance", "£10.00", "0.00", "0.00"), [260, [70, "There were no transactions during this period."]]]);
    expect(() => read(none, pot("£20.00", ...pay(281, "05/10/2022", "20.00", "20.00", "Deposit")))).toThrow(/no payments on it/);
  });

  const part = (from: string, to: string, ...rows: [number, ...Bit[]][]) => draw([
    [60, [50, "Opening balance"], [300, from, "r"]], [74, [50, "Closing balance"], [300, to, "r"]],
    [150, [50, "Date (UTC)"], [130, "Description"], [390, "Money out", "r"], [460, "Money in", "r"], [540, "Balance", "r"]], ...rows]);
  const june = part("£100.00", "£120.00", [170, [50, "20 Jul 2026"], [130, "Oak"], [390, "£30.00", "r"], [540, "£120.00", "r"]], [190, [50, "5 Jun 2026"], [130, "Hill"], [460, "£50.00", "r"], [540, "£150.00", "r"]]);
  const august = part("£120.00", "£250.00", [170, [50, "25 Aug 2026"], [130, "Elm"], [390, "£70.00", "r"], [540, "£250.00", "r"]], [190, [50, "1 Aug 2026"], [130, "Hill"], [460, "£200.00", "r"], [540, "£320.00", "r"]]);
  test("Revolut: two parts of a period, each newest first, in either order", () => {
    for (const s of [read(june, august), read(august, june)]) {
      expect(s.rows.map((r) => r.amount)).toEqual([5000, -3000, 20000, -7000]);
      expect([s.opening, s.closing, s.check.status]).toEqual([10000, 25000, "matched"]);
    }
  });
  test("two accounts over the same days are not joined into one", () => {
    const other = part("£7.00", "£9.00", [170, [50, "18 Jul 2026"], [130, "Ash"], [460, "£1.00", "r"], [540, "£9.00", "r"]], [190, [50, "6 Jun 2026"], [130, "Ash"], [460, "£1.00", "r"], [540, "£8.00", "r"]]);
    const s = read(june, other);
    expect(s.check.status).toBe("mismatch");
    expect(s.notes!.join()).toMatch(/more than one account/);
  });
  test("an overdrawn balance with its sign or letters set apart (Santander, NatWest)", () => {
    const row = (...balance: Bit[]) => read(draw([[80, [50, "Date"], [120, "Description"], [390, "Money in", "r"], [460, "Money out", "r"], [530, "Balance", "r"]],
      [94, [120, "Opening balance"], [530, "£ 100.00", "r"]], [108, [50, "09/07/2026"], [120, "OAK"], [460, "£ 125.71", "r"], ...balance]]));
    for (const s of [row([530, "£ - 25.71", "r"]), row([530, "25.71", "r"], [538, "OD"])]) expect([s.closing, s.check.status]).toEqual([-2571, "matched"]);
  });
});
