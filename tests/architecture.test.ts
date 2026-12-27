import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { expect, test } from "vitest";

// The layers of docs/architecture.md, checked: app -> ui -> browser -> core. Nothing points the other way.
const files = (dir: string) => readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f) && !f.endsWith(".d.ts")).map((f) => join(dir, f));
const imports = (file: string) => [...readFileSync(file, "utf8").matchAll(/(?:from|import)\s*\(?\s*"([^"\s]+)"/g)].map((m) => m[1]!);
const layerOf = (file: string, to: string) => relative("src", resolve(file, "..", to)).split("/")[0]!;

const ALLOWED: Record<string, { layers: string[]; packages: string[] }> = {
  core: { layers: ["core"], packages: ["fflate"] },
  browser: { layers: ["browser", "core"], packages: [] },
  ui: { layers: ["ui", "browser", "core"], packages: ["react"] },
  app: { layers: ["app", "ui"], packages: ["react", "next", "pdfjs-dist", "@fontsource-variable"] },
};

test.each(Object.keys(ALLOWED))("%s only uses the layers below it", (layer) => {
  const { layers, packages } = ALLOWED[layer]!, found = files(`src/${layer}`);
  expect(found.length).toBeGreaterThan(0);
  const wrong = found.flatMap((f) => imports(f).filter((to) => (to.startsWith(".") ? !layers.includes(layerOf(f, to)) : !packages.some((p) => to === p || to.startsWith(`${p}/`)))).map((to) => `${f} uses ${to}`));
  expect(wrong).toEqual([]);
});

test("core does not touch the browser", () => {
  expect(files("src/core").filter((f) => /\b(document|window|localStorage|indexedDB|navigator|location)\s*[.[]/.test(readFileSync(f, "utf8")))).toEqual([]);
});

const SENDS = /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\s*\(/;
test("nothing uses the network", () => {
  expect(files("src").filter((f) => SENDS.test(readFileSync(f, "utf8")))).toEqual([]);
});

test("there are no form elements, which a sandboxed frame may silently ignore", () => {
  expect(files("src/ui").filter((f) => readFileSync(f, "utf8").includes("</form>"))).toEqual([]);
});
