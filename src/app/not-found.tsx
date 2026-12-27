import type { Metadata } from "next";
import { Footer, Header } from "../ui/site";
import { site } from "./site";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <>
      <Header site={site} at="none" />
      <main className="wrap page">
        <h1>This page is not here.</h1>
        <p className="soft lead">The address may have a typing slip in it.</p>
        <p className="bar" style={{ marginTop: 28 }}><a className="main" href={site.check}>Open the tool</a><a className="quiet" href={site.home}>Go to the first page</a></p>
      </main>
      <Footer site={site} />
    </>
  );
}
