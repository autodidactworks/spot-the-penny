import { useMemo, useState } from "react";
import { board, type BoardRow, type Practice } from "../core/practice";
import type { MonthState } from "../core/job";
import { monthLong, plural } from "../core/words";
import { onEnter } from "./controls";

type Open = (client: string, account: number, settings: MonthState["settings"]) => void;
const shortMonth = (m: string) => new Date(`${m}-01`).toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });
const stateOf = (m: MonthState) => (m.causes ? `${m.causes} to fix` : m.state);

/** Clients down the side and months across, so what still needs work is seen at a glance. */
export function BoardTable({ rows, hrefOf, onOpen }: { rows: BoardRow[]; hrefOf: (id: string) => string; onOpen?: Open }) {
  // The last twelve months anyone has, whichever client that is.
  const months = [...new Set(rows.flatMap((r) => r.accounts.flatMap((a) => a.months.map((m) => m.month))))].sort().slice(-12);
  return (
    <div className="scroller" tabIndex={months.length > 3 ? 0 : undefined} role="region" aria-label="Clients and months">
      <table className="board">
        <thead><tr><th scope="col">Client</th>{months.map((m) => <th key={m} scope="col"><span aria-hidden="true">{shortMonth(m)}</span><span className="unseen">{monthLong(m)}</span></th>)}</tr></thead>
        {rows.map((r) => (
          <tbody key={r.id}>{r.accounts.map((a, i) => (
            <tr key={i}>
              <th scope="row">{i === 0 && <a href={hrefOf(r.id)}>{r.client}</a>}<small>{a.months.length || r.accounts.length > 1 ? a.name : "No statement yet"}</small></th>
              {months.map((m) => {
                const s = a.months.find((x) => x.month === m);
                if (!s) return <td key={m}><span className="unseen">No statement</span></td>;
                const tone = s.state === "Proven" ? "done" : s.causes ? "todo" : "wait";
                return <td key={m}>{onOpen ? <button type="button" className={tone} onClick={() => onOpen(r.id, a.id, s.settings)}><span className="unseen">{r.client}, {a.name}, </span><b>{shortMonth(m)}</b> {stateOf(s)}</button> : <span className={tone}><b>{shortMonth(m)}</b> {stateOf(s)}</span>}</td>;
              })}
            </tr>))}</tbody>
        ))}
      </table>
    </div>
  );
}

export function Board({ all, trying, onAdd, onOpen }: { all: Practice; trying: boolean; onAdd: (name: string) => void; onOpen: Open }) {
  const [name, setName] = useState(""), [find, setFind] = useState(""), [only, setOnly] = useState(false);
  const rows = useMemo(() => board(all), [all]), open = rows.reduce((n, r) => n + r.open, 0);
  const shown = rows.filter((r) => (!only || !open || r.open > 0) && r.client.toLowerCase().includes(find.trim().toLowerCase()));
  const add = () => { if (name.trim()) { onAdd(name.trim()); setName(""); } };
  return (
    <section id="board" aria-label="Clients">
      <div className="toolhead">
        <div><h1 className="toolname" tabIndex={-1}>{plural(rows.length, "client")}</h1><p className="soft lead">{open ? `${plural(open, "month")} still to finish. Pick one to open it.` : rows.some((r) => r.accounts.some((a) => a.months.length)) ? "Every month is proven." : "Open a client and add a statement."}</p></div>
        <div className="bar">
          {rows.length > 5 && <label className="field"><span>Find a client</span><input type="search" value={find} onChange={(e) => setFind(e.target.value)} /></label>}
          {rows.some((r) => r.open) && <button type="button" className="quiet" aria-pressed={only} onClick={() => setOnly(!only)}>Only what needs work</button>}
        </div>
      </div>
      {shown.length ? <BoardTable rows={shown} hrefOf={(id) => (trying ? `#${id}` : `#client-${id}`)} onOpen={onOpen} /> : <p className="notice">{find ? `No client is called "${find}".` : "Nothing is left to do."}</p>}
      {!trying && <div className="bar adding"><label className="field"><span>New client</span><input value={name} maxLength={80} autoComplete="off" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => onEnter(e, add)} /></label><button className="quiet" type="button" onClick={add} disabled={!name.trim()}>Add the client</button></div>}
    </section>
  );
}
