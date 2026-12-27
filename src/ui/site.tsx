import type { LoadPdf } from "../browser/reader";

/** What differs between the website and the single file: how pages are reached. */
export interface Site {
  home: string;
  check: string;
  sample: string;
  samples: string;
  privacy: string;
  /** The whole tool as one file. Null in that file itself. */
  offline: string | null;
  /** The licences of the parts it is made of. Null when they are inside the file. */
  licences: string | null;
  loadPdf: LoadPdf;
}

export const NAME = "Spot the Penny";
/** A copy built from another repository points to that one. */
export const SOURCE = process.env.NEXT_PUBLIC_SOURCE || "https://github.com/autodidactworks/spot-the-penny";

export function Header({ site, at }: { site: Site; at: "home" | "check" | "privacy" | "none" }) {
  const here = (page: typeof at) => (page === at ? "page" : undefined);
  return (
    <header className="nav wrap">
      <a className="brand" href={site.home} aria-current={here("home")}>{NAME}</a>
      <nav aria-label="Pages"><a href={SOURCE} target="_blank" rel="noreferrer">Source</a><a href={site.check} aria-current={here("check")}>Open the tool</a></nav>
    </header>
  );
}

export function Footer({ site }: { site: Site }) {
  return <footer><div className="wrap"><span>{NAME} compares two records. It is not an audit, and it never changes your books.</span><a href={site.privacy}>Privacy</a></div></footer>;
}
