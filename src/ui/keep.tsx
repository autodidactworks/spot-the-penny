import { useEffect, useRef, useState } from "react";
import { saveFile } from "../browser/save-file";
import { today } from "../browser/store";
import { isEmpty, nameOf, removeAccount, type Job } from "../core/job";
import { logged } from "../core/history";
import { changeClient, isUnused, openBackup, readBackup, removeClient, wouldReplace, writeBackup, type Practice } from "../core/practice";
import { template } from "../core/report";
import type { EditPractice, Line } from "./check";
import { DeleteButton, FilePicker } from "./controls";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const fileName = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(" ").replace(/[^\p{L}\p{N}_ &-]+/gu, "");

/** Backups, more clients, and taking things away. */
export function Keep({ all, job, account, edit, say, onOpened, go, onAdd }: { all: Practice; job: Job | null; /** The account in the address. */ account: number | undefined; edit: EditPractice; say: (line: Line, at?: string) => void; /** What was said about the files of the clients that were here is out of date. */ onOpened: () => void; go: (hash: string) => void; onAdd: () => void }) {
  const [pending, setPending] = useState<{ found: Practice; lost: Job[] } | null>(null), ask = useRef<HTMLDivElement>(null);
  // Said next to the buttons, because the top of the page is out of sight from here.
  const [here, setHere] = useState<Line | null>(null), saying = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (here) saying.current?.scrollIntoView({ block: "nearest" }); }, [here]);
  useEffect(() => {
    if (!pending) return;
    ask.current?.focus();
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") setPending(null); };
    addEventListener("keydown", close);
    return () => removeEventListener("keydown", close);
  }, [pending]);
  const many = all.clients.length > 1, open = job?.accounts.findIndex((a) => a.id === account) ?? -1, at = job && job.accounts.length > 1 ? Math.max(0, open) : -1;
  const board = () => { go("#own"); document.querySelector<HTMLElement>("#tool h1")?.focus(); };
  const take = (found: Practice) => { setPending(null); setHere(null); onOpened(); edit((p) => openBackup(p, found)); say(found.clients.length > 1 ? `The backup is open. It held ${found.clients.length} clients.` : `The backup of ${found.clients[0]!.client || "the client"} is open.`, "#own"); board(); };
  const restore = async ([f]: File[]) => {
    try { const found = readBackup(await f!.text()), lost = wouldReplace(all, found); if (lost.length) setPending({ found, lost }); else take(found); } catch (err) { setHere({ bad: (err as Error).message }); }
  };
  const save = async (only?: string) => {
    try { await saveFile(`${fileName(only ? job?.client || "client" : "all clients", "spot the penny", today())}.json`, writeBackup(all, only), "application/json"); setHere(`The backup is saved. It holds the payments of ${only ? "this client" : "every client"}, so keep it where you keep their files.`); } catch (err) { setHere({ bad: `The backup was not saved. ${(err as Error).message}` }); }
  };
  const blank = async () => { try { await saveFile("bank reconciliation template.xlsx", template(), XLSX); setHere("The blank template is saved."); } catch (err) { setHere({ bad: `The template was not saved. ${(err as Error).message}` }); } };
  const line = <p ref={saying} className={here && typeof here !== "string" ? "fail" : "soft"} role="status">{here && (typeof here === "string" ? here : here.bad)}</p>;
  if (pending) return (
    <div key="pending" className="keep" id="pending" role="alertdialog" aria-label="Replace a client" tabIndex={-1} ref={ask}>
      <p>{pending.lost.map((c) => c.client || "A client without a name").join(", ")} {pending.lost.length === 1 ? "is" : "are"} here already, and different from the backup. The one in the backup takes {pending.lost.length === 1 ? "its" : "their"} place.</p>
      <button className="quiet" type="button" onClick={() => take(pending.found)}>Use the backup</button><button className="plain" type="button" onClick={() => setPending(null)}>Keep what I have</button><button className="plain" type="button" onClick={() => void save()}>Save a backup of everything first</button>
      {line}
    </div>
  );
  return (
    <div key="keep" className="keep bar">
      {job && !isUnused(job) && <button className="plain" type="button" onClick={onAdd}>Add another client</button>}
      {job && !isEmpty(job) && <button className="plain" type="button" onClick={() => void save(job.id)}>Save a backup</button>}
      {many && <button className="plain" type="button" onClick={() => void save()}>Save a backup of all clients</button>}
      <FilePicker id="restore" className="plain" accept=".json,application/json" onFiles={(f) => void restore(f)}>Open a backup</FilePicker>
      <button className="plain" type="button" onClick={() => void blank()}>Save a blank template</button>
      {job && at >= 0 && <DeleteButton key={job.accounts[at]!.id} label={`Remove this account: ${nameOf(job.accounts[at]!, at)}`} onDelete={() => { const n = job.accounts[at]!.id; edit((p) => changeClient(p, job.id, (j) => logged(j, removeAccount(j, n), new Date().toISOString()))); document.querySelector<HTMLElement>("#tool h1")?.focus(); }}>Remove this account</DeleteButton>}
      {job && (many || !isUnused(job)) && <DeleteButton key={job.id} id="again" sure="Click again to delete this client from this browser" onDelete={() => { const fresh = crypto.randomUUID(); edit((p) => removeClient(p, job.id, fresh)); say(`${job.client || "The client"} was deleted from this browser.`, "#own"); board(); }}>Delete this client</DeleteButton>}
      {line}
    </div>
  );
}
