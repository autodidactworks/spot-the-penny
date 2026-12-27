// Puts the licences of everything the site ships with into public/licences.txt. Both builds carry that file.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

const PARTS = ["react", "react-dom", "scheduler", "next", "@swc/helpers", "pdfjs-dist", "fflate", "@fontsource-variable/atkinson-hyperlegible-next"];
const text = PARTS.map((name) => {
  const folder = new URL(`../node_modules/${name}/`, import.meta.url), { version } = JSON.parse(readFileSync(new URL("package.json", folder), "utf8"));
  const file = readdirSync(folder).find((f) => /^licen[cs]e(\.\w+)?$/i.test(f));
  if (!file) throw new Error(`${name} has no licence file.`);
  return `${name} ${version}\n\n${readFileSync(new URL(file, folder), "utf8").trim()}`;
});
mkdirSync(new URL("../public/", import.meta.url), { recursive: true });
writeFileSync(new URL("../public/licences.txt", import.meta.url), `Spot the Penny is under the MIT licence. It contains these parts, each under its own.\n\n${text.join(`\n\n${"-".repeat(80)}\n\n`)}\n`);
