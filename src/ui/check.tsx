"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ledgerFrom, readLedger, readStatement, statementFrom } from "../browser/reader";
import { change, getState, start, startAgain, subscribe } from "../browser/store";
import { NeedsColumns } from "../core/columns";
import { addAccount, addStatement, changeAccount, checkJob, isEmpty, monthStates, sampleJobs, setLedgers, setSettings, standing, wholeOf, type Account, type Checked, type Job, type MonthState } from "../core/job";
import { logged } from "../core/history";
import { Locked } from "../core/pdf";
import { addClient, changeClient, clientOf, setLogo, type Logo, type Practice } from "../core/practice";
import { day, monthLong, plural } from "../core/words";
import { Board } from "./board";
import { Columns, Password } from "./asks";
import { DeleteButton, Field, useKeptFocus, useNoStrayDrops } from "./controls";
import { AccountFiles, type FileActions } from "./files";
import { Keep } from "./keep";
import { ResultView, spoken } from "./result";
import { Footer, Header, type Site } from "./site";

export type Line = string | { bad: string };
export type EditPractice = (f: (p: Practice) => Practice) => void;
const listenToHash = (f: () => void) => { window.addEventListener("hashchange", f); return () => window.removeEventListener("hashchange", f); };
const useHash = () => useSyncExternalStore(listenToHash, () => window.location.hash, () => "");

/** The address of a client, and of one of the accounts. It is different in every tab, and the back button works. */
export const addressOf = (j: { id: string; sample?: boolean | undefined }, account?: number) => `#${j.id.startsWith("sample") ? "" : "client-"}${j.id}${account ? `/${account}` : ""}`;
const newSamples = (): Practice => ({ version: 1, clients: sampleJobs() });

export function Check({ site }: { site: Site }) {
  const state = useSyncExternalStore(subscribe, getState, () => null), hash = useHash(), [id, account] = hash.slice(1).replace(/^client-/, "").split("/");
  // The sample is never stored, so trying it cannot touch anyone's own work.
  const [samples, setSamples] = useState(newSamples), [said, setSaid] = useState<{ line: Line; at: string } | null>(null);
  const trying = hash.startsWith("#sample");
  useEffect(() => { void start(); }, []);
  useNoStrayDrops();
  useKeptFocus();
  const [asks, setAsks] = useState<Ask[]>([]), [told, setTold] = useState<Record<string, Told>>({}), [round, setRound] = useState(0);
  const newest = useRef(samples);
  useEffect(() => { newest.current = samples; }, [samples]);
  // Runs the change at once, so a file that does not belong here is refused in words by whoever adds it.
  const edit: EditPractice = useCallback((f) => { setSaid(null); if (trying) setSamples((newest.current = f(newest.current))); else void change(f); }, [trying, setSamples, setSaid]);
  const all = trying ? samples : state?.app, job = all && (clientOf(all, id ?? null) ?? (!trying && !hash.startsWith("#client-") && all.clients.length === 1 ? all.clients[0]! : null));
  const gone = !!all && !job && hash.startsWith("#client-");
  const say = (line: Line, at = location.hash) => setSaid({ line, at });
  const go = (to: string) => { location.hash = to; };
  // Another client is another page.
  const view = job ? job.id : all ? "board" : "", first = useRef(true);
  useEffect(() => { if (!view) return; if (first.current) { first.current = false; return; } window.scrollTo(0, 0); document.querySelector<HTMLElement>("#tool h1")?.focus({ preventScroll: true }); }, [view]);
  // The same list as long as nothing in it changed. A new one would scroll the page to the answer again.
  const mine = useMemo(() => asks.filter((a) => a.job === job?.id), [asks, job?.id]);
  const add = (name: string) => { const fresh = crypto.randomUUID(); edit((p) => addClient(p, fresh, name)); go(addressOf({ id: fresh })); };
  return (
    <>
      <Header site={site} at="check" />
      <main className="wrap" id="tool">
        {state?.unopened && !trying && (state.blocked
          ? <p className="notice" role="alert">This view cannot keep your work after you close it. Save a backup before you leave.</p>
          : <div className="notice bad" role="alert"><p>Your saved work could not be opened. Reload the page to try again. Nothing is written over it, and what you do now is not saved.</p><DeleteButton sure="Click again to give up the saved work" onDelete={() => void startAgain()}>Start with nothing instead</DeleteButton></div>)}
        {state && !state.keeps && !state.unopened && !trying && <p className="notice bad" role="alert">The last change is not saved in this browser. Save a backup before you close the page.</p>}
        {trying && <p className="notice bar" id="sample-note"><span>{job ? "These are invented sample books." : "These are invented sample clients."}</span><a href={site.check}>Use your own files</a>{job ? <a href="#samples">See all sample clients</a> : <a href="#sample">Open the first one</a>}<button className="plain" type="button" onClick={() => { setSamples(newSamples()); setTold({}); setAsks([]); setRound(round + 1); }}>Start the sample again</button></p>}
        {said && said.at === hash && <p className={typeof said.line === "string" ? "notice" : "notice bad"} role="status">{typeof said.line === "string" ? said.line : said.line.bad}</p>}
        {gone && <p className="notice" role="status">This client is not in this browser any more. It was deleted, perhaps in another tab.</p>}
        {!all ? <><h1 className="toolname">Opening your work</h1><noscript><p className="notice bad">This tool reads your files inside the browser, so it needs JavaScript. Turn it on for this site and reload the page.</p></noscript></>
          : job ? <Work key={`${job.id} ${round}`} asks={mine} setAsks={setAsks} told={told[job.id] ?? NOTHING} setTold={setTold} site={site} job={job} account={Number(account) || undefined} many={all.clients.length > 1} logo={all.logo} edit={edit} trying={trying} />
            : <Board all={all} trying={trying} onAdd={add} onOpen={(j, n, settings) => { edit((p) => changeClient(p, j, (c) => changeAccount(c, n, (a) => setSettings(a, settings)))); go(addressOf({ id: j }, n)); }} />}
        {all && !trying && <Keep key={view} all={all} job={job ?? null} account={account ? Number(account) : undefined} edit={edit} say={say} onOpened={() => { setTold({}); setAsks([]); }} go={go} onAdd={() => add("")} />}
      </main>
      <Footer site={site} />
    </>
  );
}

/** A question about a file, kept outside the page of the client so it is still there when the person comes back. */
type Ask = { n: number; job: string; account: number; file: File; message: string } & ({ kind: "password" } | { kind: "columns"; side: "bank" | "books"; table: string[][] });

/** What was said about the last files of a client. */
interface Told { lines: Line[]; about: string }
const NOTHING: Told = { lines: [], about: "" };
let asked = 0;

function Work({ asks, setAsks, told: { lines, about }, setTold, site, job, account: wanted, many, logo, edit: editAll, trying }: { asks: Ask[]; setAsks: React.Dispatch<React.SetStateAction<Ask[]>>; told: Told; setTold: React.Dispatch<React.SetStateAction<Record<string, Told>>>; site: Site; job: Job; account: number | undefined; many: boolean; logo: Logo | undefined; edit: EditPractice; trying: boolean }) {
  const [busy, setBusy] = useState(""), tell = (to: Line[], of = "") => setTold((t) => ({ ...t, [job.id]: { lines: to, about: of } }));
  // A file that was read needs no word when the person comes back. One that was refused does.
  useEffect(() => () => setTold((t) => { const now = t[job.id]; return now ? { ...t, [job.id]: { ...now, lines: now.lines.filter((l) => typeof l !== "string") } } : t; }), [job.id, setTold]);
  const list = useMemo(() => checkJob(job), [job]), at = list.find((c) => c.account.id === wanted) ?? list[0]!, id = at.account.id;
  const say = useRef<HTMLDivElement>(null), ask = asks.find((a) => a.account === id);
  const edit = (f: (j: Job) => Job) => editAll((p) => changeClient(p, job.id, (j) => logged(j, f(j), new Date().toISOString())));
  // After files are read the answer is what people came for, unless one of the files was refused or needs an answer.
  useEffect(() => {
    if (!lines.length) return;
    const answer = !asks.length && lines.every((l) => typeof l === "string") && document.getElementById("result");
    if (answer) answer.scrollIntoView({ block: "start" }); else say.current?.scrollIntoView({ block: "nearest" });
  }, [lines, asks]);
  const show = (n: number) => { tell([]); location.hash = addressOf(job, n); };
  const change1 = (f: (a: Account) => Account) => edit((j) => changeAccount(j, id, f));
  /** For a file that took a while to read: the account may be gone by now. */
  const into = (n: number, f: (a: Account) => Account) => edit((j) => {
    if (!j.accounts.some((a) => a.id === n)) throw new Error("This account was closed while the file was being read, so it was not added.");
    return changeAccount(j, n, f);
  });

  /** Reads files one after another, also when more are added meanwhile. A file that cannot be used says why and leaves the others alone. */
  const queue = useRef({ turn: Promise.resolve(), waiting: 0, said: [] as Line[] });
  const read = (files: File[], side: "bank" | "books", one: (f: File) => Promise<Line[]>): Promise<boolean> => {
    const q = queue.current, wonder = (a: { kind: "password" } | { kind: "columns"; side: "bank" | "books"; table: string[][] }, file: File, message: string) => setAsks((list) => [...list.filter((x) => side === "bank" || x.job !== job.id || x.account !== id || x.kind !== "columns" || x.side !== "books"), { ...a, n: ++asked, job: job.id, account: id, file, message }]);
    let taken = true;
    q.waiting++;
    q.turn = q.turn.then(async () => {
      for (const f of files) {
        setBusy(`Reading ${f.name}`);
        try { q.said.push(...(await one(f))); } catch (err) {
          const message = (err as Error).message;
          if (err instanceof NeedsColumns && err.table.length && err.table.some((r) => r.length > 1)) wonder({ kind: "columns", side, table: err.table }, f, message);
          else if (err instanceof Locked) wonder({ kind: "password" }, f, message);
          else { taken = false; q.said.push({ bad: message.includes(f.name) ? message : `${f.name}: ${message}` }); }
        }
      }
      if (--q.waiting) return;
      setBusy(""); tell(q.said, at.name); q.said = [];
    });
    return q.turn.then(() => taken);
  };
  const addOne = async (f: File, password?: string) => { const s = await readStatement(f, site.loadPdf, password); into(id, (a) => addStatement(a, s)); return `${f.name}, ${plural(s.rows.length, "line")} read.`; };
  const actions: FileActions = {
    change: change1,
    statements: (files) => read(files, "bank", async (f) => [await addOne(f)]),
    ledger: (files) => read(files.slice(0, 1), "books", async (f) => {
      const ledgers = await readLedger(f);
      into(id, (a) => setLedgers(a, ledgers));
      // A question about older books has no use any more, and its answer would replace these.
      setAsks((list) => list.filter((x) => x.job !== job.id || x.account !== id || x.kind !== "columns" || x.side !== "books"));
      return [`${f.name} was read.`, ...(files.length > 1 ? [{ bad: "Only the first file was used. The books need one export for each account." }] : [])];
    }),
  };
  const answered = (line?: Line) => { setAsks((a) => a.filter((x) => x !== ask)); tell(line ? [line] : [], at.name); };

  return (
    <>
      <div className="toolhead">
        <div>
          {(many || trying) && <p className="up"><a className="plain" href={trying ? "#samples" : "#own"}>All clients</a></p>}
          <h1 className="toolname" tabIndex={-1}>{job.client || "Check one client"}</h1>
          {!trying && <Field label="Client name, for the proof" value={job.client} maxLength={80} onSave={(t) => { const client = t.trim(); edit((j) => ({ ...j, client })); return client; }} />}
        </div>
        {(list.length > 1 || at.result) && <Accounts list={list} open={id} onOpen={show} onAdd={() => { const last = list.at(-1)!.account; if (last.name || last.statements.length || last.ledgers.length) { edit(addAccount); show(job.nextId); } else show(last.id); }} />}
      </div>
      {!trying && !many && isEmpty(job) && <p className="bar"><a className="plain" href={site.sample}>Try it with sample books first</a></p>}
      <AccountFiles key={`files ${id}`} checked={at} actions={actions} busy={busy} />
      {ask?.kind === "password" && <Password key={`ask ${ask.n}`} file={ask.file.name} message={ask.message} onSkip={() => answered()} onOpen={async (word) => answered(await addOne(ask.file, word))} />}
      {ask?.kind === "columns" && <Columns key={`ask ${ask.n}`} file={ask.file.name} message={ask.message} table={ask.table} side={ask.side} onSkip={() => answered()} onUse={(c) => {
        if (ask.side === "bank") { const s = statementFrom(ask.table, c, ask.file.name); into(id, (a) => addStatement(a, s)); answered(`${ask.file.name}, ${plural(s.rows.length, "line")} read.`); }
        else { const ledgers = ledgerFrom(ask.table, c, ask.file.name); into(id, (a) => setLedgers(a, ledgers)); answered(`${ask.file.name} was read.`); }
      }} />}
      <p className="unseen" role="status">{busy ? "" : spoken(at)}</p>
      <div className="messages" role="status" ref={say}>{busy ? <p>{busy}</p> : <>{lines.length > 0 && list.length > 1 && about && about !== at.name && <p className="soft">For {about}:</p>}{lines.map((l, i) => (typeof l === "string" ? <p key={i}>{l}</p> : <p key={i} className="fail">{l.bad}</p>))}</>}</div>
      {at.bank && <Months key={`months ${id}`} job={job} account={at.account} change={change1} />}
      {at.result && <ResultView key={`result ${id}`} client={job.client} log={job.log} checked={at} result={at.result} change={change1} logo={logo} onLogo={(l) => editAll((p) => setLogo(p, l))} />}
    </>
  );
}

function Accounts({ list, open, onOpen, onAdd }: { list: Checked[]; open: number; onOpen: (id: number) => void; onAdd: () => void }) {
  const says = (c: Checked) => (!c.bank ? "No statement" : !c.result ? "No books" : `${standing(c.result)}, to ${day(c.result.to)}`);
  return (
    <div className="accounts" role="group" aria-label="Accounts of this client">
      {list.map((c) => <button key={c.account.id} type="button" aria-pressed={c.account.id === open} onClick={() => onOpen(c.account.id)}><b>{c.name}</b><small className={c.result?.proven ? "ok" : ""}>{says(c)}</small></button>)}
      <button type="button" className="add" onClick={onAdd}>Add an account</button>
    </div>
  );
}

/** Each month by itself with how it stands, and all of them together. */
function Months({ job, account, change }: { job: Job; account: Account; change: FileActions["change"] }) {
  const months = monthStates(job, job.accounts.indexOf(account)), { settings } = account;
  if (months.length < 2) return null;
  const pick = (s: MonthState["settings"]) => ({ "aria-pressed": settings.from === s.from && settings.to === s.to, onClick: () => change((a) => setSettings(a, s)) });
  return (
    <div id="months" role="group" aria-label="What to check">
      <button type="button" {...pick(wholeOf(account))}><b>All together</b><small>{plural(months.length, "month")}</small></button>
      {months.map((m) => <button key={m.month} type="button" {...pick(m.settings)}><b>{monthLong(m.month)}</b><small className={m.state === "Proven" ? "ok" : ""}>{m.causes ? `${m.causes} to fix` : m.state}</small></button>)}
    </div>
  );
}
