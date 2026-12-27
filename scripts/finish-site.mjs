// The last step of a build: puts the single file on the website, and lets /check/ work as well as /check.
import { copyFileSync, mkdirSync } from "node:fs";

copyFileSync("dist/offline/index.html", "out/spot-the-penny.html");
for (const page of ["check", "privacy"]) { mkdirSync(`out/${page}`, { recursive: true }); copyFileSync(`out/${page}.html`, `out/${page}/index.html`); }
