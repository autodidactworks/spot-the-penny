import type { Site } from "../ui/site";

/** The bundler gives the worker its own file on this site, so nothing comes from anywhere else. */
async function loadPdf() {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
  return pdfjs;
}

// On GitHub Pages the site lives under the name of the repository.
const base = process.env.NEXT_PUBLIC_BASE ?? "";

export const site: Site = {
  home: `${base}/`, check: `${base}/check#own`, sample: `${base}/check#sample`, samples: `${base}/check#samples`, privacy: `${base}/privacy`,
  offline: `${base}/spot-the-penny.html`, licences: `${base}/licences.txt`, loadPdf,
};
