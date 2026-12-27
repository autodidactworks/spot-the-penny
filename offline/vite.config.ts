import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// The same tool as one HTML file that opens without a server. The meta policy makes the browser itself
// refuse any network request.
const policy = "default-src 'none'; script-src 'unsafe-inline'; worker-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";
const lock = { name: "no-network", transformIndexHtml: (html: string) => html.replace("<head>", `<head>\n<meta http-equiv="Content-Security-Policy" content="${policy}">`) };

// Whoever opens the page source finds the licences of the parts inside.
const notices = { name: "licences", transformIndexHtml: (html: string) => html.replace("</body>", () => `<script type="text/plain" id="licences">\n${readFileSync(new URL("../public/licences.txt", import.meta.url), "utf8")}</script>\n</body>`) };

export default defineConfig(({ command }) => ({
  root: import.meta.dirname,
  plugins: [react(), viteSingleFile(), ...(command === "build" ? [notices, lock] : [])],
  define: { "process.env.NEXT_PUBLIC_SOURCE": JSON.stringify(process.env.NEXT_PUBLIC_SOURCE ?? "") },
  publicDir: false,
  build: { target: "es2023", outDir: "../dist/offline", emptyOutDir: true },
}));
