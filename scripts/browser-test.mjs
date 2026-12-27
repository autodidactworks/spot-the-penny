// Uses the built tool in a real browser: the website as GitHub Pages serves it, the offline file, and a sandboxed frame.
// Usage: npm run build && npm run test:browser [-- screenshot folder]
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import assert from "node:assert/strict";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { chromium } from "playwright-core";

const shots = process.argv[2], downloads = mkdtempSync(join(tmpdir(), "browser-test-"));
const BASE = process.env.NEXT_PUBLIC_BASE ?? "/spot-the-penny", PORT = 3417, SITE = `http://localhost:${PORT}${BASE}`, OFFLINE = `file://${process.cwd()}/dist/offline/index.html`;
const website = { own: `${SITE}/check#own`, sample: `${SITE}/check#sample`, samples: `${SITE}/check#samples`, home: `${SITE}/`, privacy: `${SITE}/privacy` };
const offline = Object.fromEntries(["own", "sample", "samples", "home", "privacy"].map((p) => [p, `${OFFLINE}#${p}`]));
const file = (name, text, mimeType = "text/csv") => ({ name, mimeType, buffer: Buffer.from(text) });

// The books of samples/grouped-days.pdf, with a missing fee, a bill typed wrong, one entered twice and one not at the bank yet.
const RIGHT = [["07/04/2026", "Studio North, invoice 41", 1450], ["07/04/2026", "Screwfix", -48.99], ["09/04/2026", "Vodafone", -28], ["14/04/2026", "Trainline", -62.4], ["20/04/2026", "Tesco", -42.15], ["05/05/2026", "Hargreave & Co, invoice 42", 980], ["05/05/2026", "Hiscox Insurance", -19.5], ["11/05/2026", "Adobe", -56.98], ["19/05/2026", "Google Ads", -75], ["02/06/2026", "Studio North, invoice 43", 1625], ["09/06/2026", "Vodafone", -28], ["23/06/2026", "Shell Wetherby", -51.3], ["02/07/2026", "HMRC", -800], ["03/07/2026", "Account fee", -6.5]];
const WRONG = [...RIGHT.slice(0, 10), ["04/06/2026", "Studio North, invoice 43", 1625], RIGHT[10], ["23/06/2026", "Shell Wetherby", -53.1], RIGHT[12], ["03/07/2026", "Pennine Timber", -120]];
const ledgerCsv = (rows) => { let run = 2104.55; return ["Date,Description,Amount,Balance", `,Opening balance,,${run}`, ...rows.map(([d, t, a]) => { run = Math.round((run + a) * 100) / 100; return `${d},"${t}",${a},${run}`; })].join("\n"); };
const ledgerXlsx = (rows) => {
  const cells = ledgerCsv(rows).split("\n").map((l) => l.match(/("[^"]*"|[^,]*)(,|$)/g).slice(0, 4).map((c) => c.replace(/,$/, "").replace(/"/g, "").replace(/&/g, "&amp;")));
  const sheet = `<worksheet><sheetData>${cells.map((r, i) => `<row r="${i + 1}">${r.map((c, j) => `<c r="${"ABCD"[j]}${i + 1}" t="inlineStr"><is><t>${c}</t></is></c>`).join("")}</row>`).join("")}</sheetData></worksheet>`;
  return { name: "corrected.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(zipSync({ "xl/workbook.xml": strToU8("<workbook/>"), "xl/worksheets/sheet1.xml": strToU8(sheet) })) };
};
const ANOTHER = file("savings.csv", "Number,Date,Account,Amount,Subcategory,Memo\n,07/04/2026,01-02-03 87654321,100.00,CREDIT,INTEREST\n");

/** A page that notes every error and every request that is not one of the site's own files. */
async function open(context, url, sent = []) {
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && page.errors.push(m.text()));
  page.on("request", (r) => { if (/^(https?|wss?):/.test(r.url())) sent.push(r); });
  await page.goto(url);
  return page;
}
const gap = (page) => page.textContent("#gap");
const has = (page, selector, text) => page.locator(selector, { hasText: text }).first().waitFor();
const shot = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };

/** One client from two files to the proof, then every other way in and out, more clients, two tabs and a phone. */
async function testWork(urls, label) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true }), sent = [];
  const page = await open(context, urls.own, sent);
  const save = async (text) => { const [d] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: text }).first().click()]); const path = join(downloads, `${label} ${d.suggestedFilename()}`); await d.saveAs(path); return path; };
  const mark = page.getByRole("button", { name: /^Mark as fixed/ });
  await page.getByLabel("Client name, for the proof").fill("Test & Client");
  await page.setInputFiles("#statements", ["samples/grouped-days.pdf", "samples/scan.pdf"]);
  await has(page, "#bank-box li", "Adds up");
  await has(page, ".messages .fail", "scan.pdf");
  await page.setInputFiles("#ledger", file("books.csv", ledgerCsv(WRONG)));
  await page.waitForSelector("#result");
  assert.equal(await gap(page), "£1,509.70");
  assert.equal(await page.locator(".causes > li").count(), 4);
  const causes = await page.innerText(".causes");
  for (const t of ["Missing from the books", "Entered twice", "Typed wrong", "Not at the bank yet"]) assert.ok(causes.includes(t), `no "${t}"`);
  await shot(page, `${label}-result`);

  // A note, a signature that a change makes old, a match by hand, and all of it undone again.
  await page.getByRole("button", { name: /Add a note: .*account fee/i }).click();
  assert.equal(await page.evaluate(() => document.activeElement.labels?.[0]?.textContent), "Note, printed on the proof", "the keyboard is not in the new note");
  await page.getByLabel("Note, printed on the proof").fill("Goes to bank charges"); await page.keyboard.press("Tab");
  await has(page, "#paper", "Note: Goes to bank charges");
  await page.getByLabel("Prepared by").fill("A Khan"); await page.keyboard.press("Tab");
  await has(page, "#paper", "Prepared by A Khan");
  await page.locator(".causes > li", { hasText: /account fee/i }).first().locator("summary").click();
  await page.locator(".joiner select").first().selectOption({ label: await page.locator(".joiner select").first().locator("option", { hasText: "Pennine" }).innerText() });
  await page.getByRole("button", { name: "Put them together" }).first().click();
  await page.waitForFunction(() => document.querySelectorAll(".causes > li").length === 3);
  await has(page, ".signs", "something changed since");
  assert.ok(!(await page.innerText("#paper")).includes("A Khan"));
  await page.getByRole("button", { name: "These are two different payments" }).first().click();
  await page.waitForFunction(() => document.querySelectorAll(".causes > li").length === 4);
  await has(page, "#paper", "Prepared by A Khan");

  // The page stays where it is when a cause is marked, and a name still in its box does not swallow the click on a button.
  const place = await mark.first().evaluate((e) => { e.scrollIntoView({ block: "center" }); return window.scrollY; });
  await mark.first().click(); await page.getByRole("button", { name: /^Undo/ }).first().waitFor();
  assert.ok(Math.abs(await page.evaluate(() => window.scrollY) - place) < 5, "the page jumped after Mark as fixed");
  await page.getByRole("button", { name: /^Undo/ }).first().click();
  await page.waitForFunction(() => document.querySelectorAll(".causes > li").length === 4);
  await page.getByLabel("Reviewed by").fill("S Okoro");
  await save("Save as PDF");
  await has(page, "#paper", "S Okoro");
  await page.getByLabel("Reviewed by").fill(""); await page.keyboard.press("Tab");

  // On paper only the proof, in dark words.
  await page.emulateMedia({ media: "print" });
  assert.deepEqual([await page.locator("#paper").isVisible(), await page.locator("#result").isVisible(), await page.locator("#files").isVisible(), await page.locator("#paper td").first().evaluate((e) => getComputedStyle(e).color)], [true, false, false, "rgb(0, 0, 0)"]);
  await page.emulateMedia({ media: "screen" });

  // The same as files: PDF, Excel, corrections, missing lines, and the logo on the page.
  assert.equal(readFileSync(await save("Save as PDF")).subarray(0, 5).toString(), "%PDF-");
  const sheets = Object.entries(unzipSync(readFileSync(await save("Save as Excel")))).filter(([n]) => /sheet\d/.test(n)).map(([, b]) => strFromU8(b)).join("");
  for (const t of ["Goes to bank charges", "Put together by hand", "Studio North, invoice 43", "Test &amp; Client"]) assert.ok(sheets.includes(t), `the workbook has no "${t}"`);
  assert.match(readFileSync(await save("List of 3 corrections (CSV)"), "utf8"), /Entered twice,"Studio North, invoice 43"/);
  assert.equal(readFileSync(await save("Only the 1 missing line (CSV)"), "utf8").split("\r\n").length, 3);
  const dot = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 400; c.height = 100; const g = c.getContext("2d"); g.fillStyle = "#c33"; g.fillRect(0, 0, 400, 100); return c.toDataURL().split(",")[1]; });
  await page.setInputFiles("#logo", { name: "logo.png", mimeType: "image/png", buffer: Buffer.from(dot, "base64") });
  await page.waitForSelector("#paper img");
  assert.ok(!(await page.innerText("#paper")).includes("Spot the Penny"));
  assert.ok(readFileSync(await save("Save as PDF")).includes("/Subtype /Image"));

  // Every line, searched, and one match taken apart and put back.
  await page.click("#every summary");
  await page.getByLabel("Name, date or amount").fill("hiscox");
  await page.waitForFunction(() => document.querySelectorAll("#every li").length === 1);
  await page.getByRole("button", { name: /^Take them apart/ }).click();
  await page.waitForFunction(() => document.querySelectorAll(".causes > li").length > 4);
  await page.getByRole("button", { name: "Undo: put it back with its match" }).first().click();
  await page.waitForFunction(() => document.querySelectorAll(".causes > li").length === 4);

  // Down to nothing, then the corrected books as an Excel file.
  await page.locator(".pick", { hasText: "Shell" }).click();
  assert.deepEqual(await page.locator("#sides .hit").allInnerTexts().then((l) => l.map((t) => t.match(/£[\d.]+/)[0])), ["£51.30", "£53.10"]);
  while (await mark.count()) await mark.first().click();
  assert.equal(await gap(page), "£120.00");
  // One month by itself, and all of them again.
  await page.click("#months >> text=June 2026");
  await has(page, "#result", "1 June 2026 to 30 June 2026");
  await page.click("#months >> text=All together");
  await page.setInputFiles("#ledger", ledgerXlsx([...RIGHT, ["03/07/2026", "Pennine Timber", -120]]));
  await has(page, "#result", "Proven.");
  const paper = await page.innerText("#paper");
  for (const t of ["Test & Client: the books match the bank", "Put right", "Not at the bank yet: Pennine Timber", "Left unexplained", "grouped-days.pdf with corrected.xlsx"]) assert.ok(paper.includes(t), `the proof has no "${t}"`);
  await page.click("#history summary");
  await has(page, "#history", "Replaced the export of the books with corrected.xlsx");
  await shot(page, `${label}-proven`);

  // A statement of another account is refused here and welcome as another account.
  await page.setInputFiles("#statements", ANOTHER);
  await has(page, ".messages .fail", "another account of this client");
  await page.click("text=Add an account");
  await page.setInputFiles("#statements", ANOTHER);
  await has(page, "#bank-box li", "savings.csv");
  assert.equal(await page.locator("#result").count(), 0);

  // Everything is there after a reload and in another tab.
  await page.reload();
  await has(page, "#bank-box li", "savings.csv");
  assert.equal(await page.locator(".accounts button").count(), 3);
  const other = await open(context, urls.own, sent);
  await other.getByLabel("Client name, for the proof").fill("From the other tab");
  await other.getByLabel("Client name, for the proof").press("Enter");
  await has(page, "h1", "From the other tab");

  // A second client starts empty. The board shows both, and a backup brings back what was deleted.
  const all = await save("Save a backup");
  await page.getByRole("button", { name: "Add another client" }).click();
  await has(page, "h1", "Check one client");
  assert.equal(await page.locator(".messages p").count(), 0, "messages of the client before are still there");
  assert.equal(await page.locator("#result").count(), 0);
  await page.getByLabel("Client name, for the proof").fill("Second client"); await page.keyboard.press("Tab");
  // A locked PDF asks for its password.
  await page.setInputFiles("#statements", "samples/locked.pdf");
  await page.getByLabel("Password of the PDF").fill("wrong"); await page.keyboard.press("Enter");
  await has(page, ".ask .fail", "does not open");
  await page.getByLabel("Password of the PDF").fill("penny"); await page.keyboard.press("Enter");
  await has(page, "#bank-box li", "Adds up");
  // Two locked files of one name each ask for themselves, and the question waits while the person looks at another client.
  const locked = (name) => ({ name, mimeType: "application/pdf", buffer: readFileSync("samples/locked.pdf") });
  await page.setInputFiles("#statements", [locked("same.pdf"), locked("same.pdf"), file("bad.csv", "nothing,here\n1,2\n", "image/png")]);
  await page.waitForSelector(".ask");
  await has(page, ".messages .fail", "bad.csv");
  await page.click("text=All clients"); await has(page, "#board h1", "2 clients"); await page.goBack();
  await has(page, ".messages .fail", "bad.csv");
  assert.equal(await page.locator("#ledger").count(), 1);
  for (let i = 0; i < 2; i++) {
    assert.equal(await page.getByLabel("Password of the PDF").inputValue(), "");
    await page.getByLabel("Password of the PDF").fill("penny"); await page.keyboard.press("Enter");
    await has(page, ".ask .fail", "already here");
    await page.getByRole("button", { name: "Leave it out" }).click();
  }
  await page.waitForFunction(() => !document.querySelector(".ask"));
  // Books whose headings say nothing are read once the columns are named.
  await page.setInputFiles("#ledger", file("odd.csv", ledgerCsv(RIGHT).replace("Date,Description,Amount,Balance", "Wann,Wer,Was,Stand").replace(/^,Opening.*\n/m, "")));
  await page.waitForSelector(".ask .preview");
  await shot(page, `${label}-columns`);
  await page.getByRole("button", { name: "Use these columns" }).click();
  await has(page, "#result", "Proven.");
  await page.goto(urls.own.replace("#own", "#own")); await page.evaluate(() => { location.hash = "#own"; });
  await has(page, "#board h1", "2 clients");
  await shot(page, `${label}-board`);
  await page.getByRole("button", { name: /Second client.*Jun 26 Proven/ }).click();
  await has(page, "h1", "Second client");
  await has(page, "#result", "1 June 2026 to 30 June 2026");
  await page.click("#again"); await page.click("#again");
  await has(page, "h1", "From the other tab");
  await page.click("#again"); await page.click("#again");
  await page.waitForFunction(() => !document.querySelector("#bank-box li"));
  await page.setInputFiles("#restore", all);
  await has(page, "h1", "From the other tab");
  await page.setInputFiles("#restore", file("bad.json", '{"version":1}', "application/json"));
  await has(page, ".keep .fail", "not a backup");
  assert.ok(await page.locator(".keep .fail").evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), "the answer is where the person is looking");
  await page.evaluate(() => { location.hash = "#client-gone"; });
  await has(page, "#tool .notice", "not in this browser any more");
  await page.goBack();
  await has(page, "h1", "From the other tab");

  // The sample never touches the person's own work.
  await page.goto(urls.sample);
  await page.waitForFunction(() => document.querySelector("#gap")?.textContent === "£412.60");
  await mark.first().click();
  assert.equal(await gap(page), "£226.20");
  await page.click("text=Start the sample again");
  await page.waitForFunction(() => document.querySelector("#gap")?.textContent === "£412.60");
  await page.click("text=See all sample clients");
  await has(page, "#board h1", "3 clients");
  await shot(page, `${label}-samples`);
  await page.click("#sample-note >> text=Use your own files");
  await has(page, "h1", "From the other tab");

  // Pasted rows without balances ask for them. Rows that are refused can be corrected where they are.
  await page.getByRole("button", { name: "Add another client" }).click();
  await has(page, "h1", "Check one client");
  await page.click("#bank-box .paste summary");
  await page.locator("#bank-box textarea").fill("Date\tDescription\tAmount\n45/05/2026\tOAK LTD\t100.00\n");
  await page.click("#bank-box >> text=Use these rows");
  await has(page, ".messages .fail", "could not be read");
  assert.match(await page.locator("#bank-box textarea").inputValue(), /OAK LTD/);
  await page.click("#bank-box .paste summary");
  for (const [box, rows] of [["#bank-box", "Date\tDescription\tAmount\n01/05/2026\tOAK LTD\t100.00\n30/05/2026\tSHOP\t-20.00\n"], ["#books-box", "Date\tDescription\tAmount\n01/05/2026\tOak Ltd\t100.00\n30/05/2026\tShop\t-20.00\n"]]) {
    await page.click(`${box} .paste summary`);
    await page.locator(`${box} textarea`).fill(rows);
    await page.click(`${box} >> text=Use these rows`);
    await has(page, `${box} li`, "Pasted rows.csv");
  }
  await has(page, ".verdict", "Two balances are missing");
  await page.getByLabel("Closing balance on the statement").fill("500"); await page.keyboard.press("Tab");
  assert.ok(await page.getByLabel("Closing balance on the statement").isVisible(), "the balances shut by themselves");
  await page.getByLabel("Balance your software shows on the last day").fill("500.00"); await page.keyboard.press("Tab");
  await page.waitForFunction(() => document.querySelector("#gap")?.textContent === "£0.00");
  assert.match(await page.innerText("#doubts"), /typed in, so the statement itself is not proven/);

  // Phone, every page.
  const phone = await browser.newContext({ viewport: { width: 320, height: 700 }, hasTouch: true });
  for (const [name, url] of Object.entries(urls)) {
    const p = await open(phone, url, sent);
    await p.waitForSelector("h1");
    await p.waitForTimeout(150);
    for (const s of await p.locator("details:not([open]) > summary").all()) if (await s.isVisible()) await s.click();
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} is wider than a phone`);
    const small = await p.evaluate(() => [...document.querySelectorAll("button, .nav a, label.quiet, label.main, label.plain, summary, input:not(.file), select, .board a")].filter((e) => e.getClientRects().length && e.getBoundingClientRect().height < 44).map((e) => e.textContent));
    assert.deepEqual(small, [], `${name} has targets that are too small`);
    await shot(p, `${label}-phone-${name}`);
    assert.deepEqual(p.errors, []);
    await p.close();
  }
  // An address of the page that is there twice would mean that an old copy stayed behind.
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("[id]")].map((e) => e.id).filter((x, i, all) => all.indexOf(x) !== i)), []);
  assert.deepEqual([...page.errors, ...other.errors], []);
  // Nothing leaves but requests for the site's own files.
  const strange = sent.filter((r) => label !== "site" || r.method() !== "GET" || r.postData() || !r.url().startsWith(`${SITE}/`) || !/^[\w/.~$-]*(\?[\w=.-]+)?(#.*)?$/.test(r.url().slice(SITE.length)));
  assert.deepEqual(strange.map((r) => `${r.method()} ${r.url()}`), []);
  await phone.close(); await context.close();
}

/** The browser itself refuses to send anything anywhere else, whatever the code tries. */
async function testNothingCanLeave(url) {
  let reached = 0;
  const outside = createServer((_, res) => { reached++; res.setHeader("access-control-allow-origin", "*"); res.end("x"); }).listen(0);
  const elsewhere = `http://localhost:${outside.address().port}/`, page = await browser.newPage();
  await page.goto(url);
  const tries = await page.evaluate(async (to) => {
    const refused = (directive, act) => new Promise((ok, no) => { addEventListener("securitypolicyviolation", (e) => e.effectiveDirective.startsWith(directive) && no()); act(); setTimeout(ok, 1000); });
    const add = (tag, more) => { const el = Object.assign(document.createElement(tag), more); document.body.append(el); return el; };
    const all = [
      fetch(to, { method: "POST", body: "x" }), refused("img-src", () => add("img", { src: `${to}x.png` })), refused("script-src", () => add("script", { src: `${to}x.js` })),
      refused("form-action", () => { add("iframe", { name: "sink" }); add("form", { action: to, method: "post", target: "sink" }).submit(); }),
      new Promise((ok, no) => { try { const s = new WebSocket(to.replace("http", "ws")); s.onopen = ok; s.onerror = no; } catch { no(); } }),
    ];
    navigator.sendBeacon(to, "x");
    return Promise.all(all.map((t) => t.then(() => "sent", () => "refused")));
  }, elsewhere);
  await page.waitForTimeout(300);
  outside.close(); await page.close();
  assert.deepEqual(tries, Array(5).fill("refused"));
  assert.equal(reached, 0, "something left the page");
}

/** Inside another page's sandboxed frame, workers, blob: scripts and forms are refused. The tool must still work. */
async function testInsideAFrame(sandbox) {
  const host = createServer((req, res) => {
    res.setHeader("content-type", "text/html");
    if (req.url !== "/tool") return res.end(`<iframe sandbox="${sandbox}" src="/tool#home" width="1200" height="800"></iframe>`);
    res.setHeader("content-security-policy", "script-src 'unsafe-inline'; worker-src 'none'");
    res.end(readFileSync("dist/offline/index.html"));
  }).listen(0);
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(`http://localhost:${host.address().port}/`);
  const tool = page.frameLocator("iframe");
  await tool.locator("text=Try it with sample books").click();
  await tool.locator("#gap", { hasText: "£412.60" }).waitFor();
  await tool.locator("#sample-note a").first().click();
  await tool.locator("#sample-note").waitFor({ state: "detached" });
  await tool.locator("#statements").setInputFiles("samples/grouped-days.pdf");
  await tool.locator("#bank-box li", { hasText: "Adds up" }).waitFor();
  await tool.locator("#ledger").setInputFiles(ledgerXlsx(WRONG));
  await tool.locator(".causes > li").nth(3).waitFor();
  await page.close(); host.close();
}

/** Every page carries the rule that keeps it to its own files, every link leads somewhere, and an unknown address gets the 404 page. */
async function testPages() {
  for (const path of ["/", "/check", "/privacy"]) {
    const html = (await (await fetch(SITE + path)).text()).replace('<link rel="preconnect" href="/" crossorigin=""/>', ""); // a hint of Next.js, not a link
    assert.match(html, /<meta http-equiv="Content-Security-Policy" content="default-src &#x27;none&#x27;;[^"]*connect-src &#x27;self&#x27;;/);
    for (const [, to] of html.matchAll(/(?:href|src)="(\/[^"#?]*)/g)) assert.equal((await fetch(`http://localhost:${PORT}${to}`)).status, 200, `${path} links to ${to}`);
  }
  assert.equal((await fetch(`${SITE}/share.png`)).status, 200);
  const lost = await fetch(`${SITE}/nowhere`);
  assert.equal(lost.status, 404); assert.match(await lost.text(), /This page is not here/);
}

/** The folder as GitHub Pages serves it: under the name of the repository, without .html, and with 404.html for the rest. */
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".txt": "text/plain", ".woff2": "font/woff2" };
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname), inside = normalize(path.slice(BASE.length) || "/");
  const found = path.startsWith(BASE) ? [inside.endsWith("/") ? `${inside}index.html` : inside, `${inside}.html`].map((p) => join("out", p)).find((p) => extname(p) && existsSync(p)) : undefined;
  res.writeHead(found ? 200 : 404, { "content-type": TYPES[extname(found ?? ".html")] ?? "application/octet-stream" });
  res.end(readFileSync(found ?? "out/404.html"));
}).listen(PORT);
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome" });
try {
  const run = (name, test) => test.then(() => console.log(`${name}: passed`), (err) => { err.message = `${name}: ${err.message}`; throw err; });
  await Promise.all([
    run("pages", testPages()), run("site", testWork(website, "site")), run("offline", testWork(offline, "offline")),
    run("nothing leaves the site", testNothingCanLeave(website.own)), run("nothing leaves the offline copy", testNothingCanLeave(offline.own)),
    run("in a frame", testInsideAFrame("allow-scripts allow-same-origin")), run("in a frame without storage", testInsideAFrame("allow-scripts")),
  ]);
} finally {
  await browser.close();
  server.close();
  rmSync(downloads, { recursive: true, force: true });
}
