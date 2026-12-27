// Takes the pictures in the README and the one shown with a shared link, from the invented samples.
// Usage: npm run build && npm run pictures
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const page = (hash) => new URL(`../dist/offline/index.html${hash}`, import.meta.url).href;
const folder = new URL("../docs/pictures/", import.meta.url).pathname;
mkdirSync(folder, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome" });

async function take(hash, path, { width = 1280, height = 800, clip, top, css } = {}) {
  const p = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, reducedMotion: "reduce" });
  await p.goto(page(hash));
  await p.locator("h1").first().waitFor();
  if (css) await p.addStyleTag({ content: css });
  await p.evaluate(() => document.fonts.ready);
  if (top) await p.locator(top).first().evaluate((el) => scrollTo(0, el.getBoundingClientRect().top + scrollY - 40));
  await p.waitForTimeout(600);
  await p.screenshot({ path, clip });
  await p.close();
}

await take("", `${folder}home.png`, { height: 760 });
await take("#samples", `${folder}clients.png`, { height: 800 });
await take("#sample", `${folder}result.png`, { height: 1000, top: process.env.RESULT ?? "#result" });
await take("", new URL("../public/share.png", import.meta.url).pathname, { width: 1200, height: 630, css: ".nav nav { display: none }" });
await browser.close();
