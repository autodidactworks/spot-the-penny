import type { Metadata } from "next";
import "@fontsource-variable/atkinson-hyperlegible-next";
import "./globals.css";

const base = process.env.NEXT_PUBLIC_BASE ?? "", dev = process.env.NODE_ENV === "development";
const title = "Spot the Penny: find why the books don't match the bank";
const description = "Free bank reconciliation in the browser, for UK bookkeepers. Add the statement and the ledger export, and see each missing, doubled or mistyped payment until the whole difference is explained.";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE || "https://autodidactworks.github.io"),
  title: { default: title, template: "%s | Spot the Penny" },
  description,
  openGraph: { title, description, type: "website", locale: "en_GB", images: [{ url: `${base}/share.png`, width: 1200, height: 630, alt: "Spot the Penny: find why the books don't match the bank. Two stacks of ledger lines, with four lines out of place." }] },
  twitter: { card: "summary_large_image" },
};

/**
 * connect-src backs the promise of the product: the page can only reach its own files. GitHub Pages sends no headers of
 * one's own, so the rule stands in the page. Next.js puts its start-up data in inline scripts, hence 'unsafe-inline'.
 */
const policy = [
  "default-src 'none'", `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`, "worker-src 'self'", "style-src 'self' 'unsafe-inline'", "font-src 'self'",
  "img-src 'self' data:", `connect-src 'self'${dev ? " ws:" : ""}`, "form-action 'none'", "base-uri 'none'",
].join("; ");

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en-GB"><head><meta httpEquiv="Content-Security-Policy" content={policy} /><meta name="referrer" content="no-referrer" /></head><body>{children}</body></html>;
}
