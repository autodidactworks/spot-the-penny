import { useEffect, useLayoutEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/atkinson-hyperlegible-next";
import "../src/app/globals.css";
import { Check } from "../src/ui/check";
import { Landing, Privacy } from "../src/ui/pages";
import type { Site } from "../src/ui/site";

/**
 * pdf.js finds the worker code on globalThis.pdfjsWorker, which that file sets, and then runs it in the page.
 * A real worker needs a blob: address, and a page inside a sandboxed frame refuses to load one.
 */
async function loadPdf() {
  await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs");
  return import("pdfjs-dist/legacy/build/pdf.min.mjs");
}

const site: Site = { home: "#home", check: "#own", sample: "#sample", samples: "#samples", privacy: "#privacy", offline: null, licences: null, loadPdf };
const PAGES = { home: Landing, check: Check, privacy: Privacy };
const pageOf = (hash: string): keyof typeof PAGES => (/^#(own|sample|client-)/.test(hash) ? "check" : hash === "#privacy" ? "privacy" : "home");

/** The pages of the website in one file, reached by the part of the address after the #. */
function App() {
  const [page, setPage] = useState(() => pageOf(location.hash));
  useEffect(() => {
    const go = () => setPage(pageOf(location.hash));
    addEventListener("hashchange", go);
    return () => removeEventListener("hashchange", go);
  }, []);
  useLayoutEffect(() => { scrollTo(0, 0); }, [page]);
  const Page = PAGES[page];
  return <Page site={site} />;
}

createRoot(document.getElementById("root")!).render(<App />);
