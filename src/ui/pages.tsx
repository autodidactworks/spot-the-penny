"use client";

import { checkJob, sampleJob, sampleJobs } from "../core/job";
import { board } from "../core/practice";
import { size } from "../core/words";
import { BoardTable } from "./board";
import { Bridge } from "./bridge";
import { Footer, Header, SOURCE, type Site } from "./site";
import { Stacks } from "./stacks";

const sample = checkJob(sampleJob())[0]!.result!, clients = board({ version: 1, clients: sampleJobs() });

const DOES: [string, string][] = [
  ["Reads what banks give you", "PDF, CSV, Excel, OFX, QBO, QIF, MT940 and CAMT.053. PDFs may have a password. When the headings say nothing, you name the columns."],
  ["Matches the way people pay", "One payment for three invoices, takings after the card fee, wages that repeat, cheques that arrive a month later."],
  ["Gives a reason for every line", "Search all of them and see the rule that matched each one. Take a match apart, or put two lines together by hand."],
  ["Keeps every client in one place", "Months and accounts on one board, each proven, to fix or waiting for its books. Nothing to sign up for."],
  ["Hands over the result", "A proof as PDF with your logo and the names of who prepared and reviewed it, an Excel workbook, and the corrections as CSV."],
  ["Remembers what was done", "Notes on a line, a history of every decision, backups you can move to another computer."],
];
const LEAVES: [string, string][] = [
  ["No live link to Xero, QuickBooks or a bank", "Those need a server with secret keys. You export a file instead."],
  ["No scans or photos", "Only files with text in them. A guess at a blurred figure is worse than none."],
  ["No shared logins and no sync", "The work stays in one browser. A backup file moves it."],
  ["Pounds only", "And statements from UK banks."],
];

export function Landing({ site }: { site: Site }) {
  return (
    <>
      <Header site={site} at="home" />
      <main>
        <div className="wrap" id="hero">
          <div>
            <h1>Find why the books don't match the bank.</h1>
            <p>Drop in the bank statement and the bank account from QuickBooks or Xero. See every missing, doubled or mistyped payment, down to the penny.</p>
            <div className="bar"><a className="main" href={site.sample}>Try it with sample books</a><a className="quiet" href={site.check}>Use your own files</a></div>
            <p className="soft small">Free and open source. No sign-up, and no file leaves your computer.</p>
          </div>
          <Stacks />
        </div>
        <section className="band"><div className="wrap two">
          <div><h2>This {size(sample.difference!)} was {["no", "one", "two", "three", "four"][sample.causes.length]} things.</h2><p className="soft lead">A list of lines that did not match still leaves you guessing. This keeps going until the causes add up to the whole difference.</p><p className="soft small">From the invented sample books in the tool.</p></div>
          <Bridge books={sample.booksClosing!} causes={sample.causes} bank={sample.bankClosing!} />
        </div></section>
        <section className="band"><div className="wrap">
          <div className="two"><h2>Every client, every month, on one page.</h2><p className="soft lead">A month is only called proven when the printed balances add up and nothing is left unexplained.</p></div>
          <div className="showboard"><BoardTable rows={clients} hrefOf={(id) => (id === "sample" ? site.sample : `${site.samples.replace(/#.*/, "")}#${id}`)} /></div>
        </div></section>
        <section className="band"><div className="wrap two" id="does">
          <h2>What it does</h2>
          <dl>{DOES.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl>
        </div></section>
        <section className="band"><div className="wrap two" id="leaves">
          <h2>What it leaves out</h2>
          <div><dl>{LEAVES.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl>
            <p className="soft small">It has been tested on invented files only. Try it on a month you already know the answer to first.</p></div>
        </div></section>
        <section className="band"><div className="wrap two">
          <h2>Take it with you.</h2>
          <div><p className="soft lead">{site.offline ? "The whole tool is also one file that opens without the internet." : "This copy is the whole tool in one file. It opens without the internet."} The code is on GitHub, with how the matching works and how it was tested.</p>
            <p className="bar">{site.offline && <a className="quiet" href={site.offline} download="spot-the-penny.html">Save the offline copy</a>}<a className="quiet" href={SOURCE} target="_blank" rel="noreferrer">Read the code</a></p></div>
        </div></section>
      </main>
      <Footer site={site} />
    </>
  );
}

export function Privacy({ site }: { site: Site }) {
  return (
    <>
      <Header site={site} at="privacy" />
      <main className="wrap page prose">
        <h1>Your files stay with you.</h1>
        <h2>What stays in your browser</h2>
        <p>Statements, ledger exports, names, amounts, your logo and the results. They are read and kept on this computer, in this browser. There is no account, and there is no copy on a server.</p>
        <p>Clearing your browser's data for this site deletes the work. Save a backup first if you need it. The backup is not encrypted. Anyone who uses this browser on this computer can open the work.</p>
        <h2>What the page sends</h2>
        <p>Nothing about you or your files. No visits are counted and there are no cookies. The page also tells the browser to refuse any connection to another site, so a mistake in the code could not send your files away.</p>
        {site.offline && <p>The website is hosted by GitHub Pages. As with any website, the company that hosts it sees the internet address your browser connects from. The offline copy does not even do that.</p>}
        <h2>What it does not do</h2>
        <p>It does not connect to your bank or your ledger, it does not change your books, and no AI reads your files. The matching follows fixed rules, so the same files always give the same answer.</p>
        <h2>What it is made of</h2>
        <p>The code is free to use and change under the MIT licence. It contains parts by others, such as Mozilla's PDF reader and the Atkinson Hyperlegible typeface. {site.licences ? <a href={site.licences}>Their licences</a> : "Their licences are inside this file, at the end of its source."}{site.licences && "."}</p>
      </main>
      <Footer site={site} />
    </>
  );
}
