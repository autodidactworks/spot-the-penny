import { useEffect, useRef, useState } from "react";
import { arrange, guess, widthOf, wrongWith, type Choice } from "../core/columns";
import { onEnter } from "./controls";

/** Moves the keyboard and the screen to a question that a file has raised. */
function useAsked() {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); ref.current?.scrollIntoView({ block: "center" }); }, []);
  return ref;
}

export function Password({ file, message, onOpen, onSkip }: { file: string; message: string; onOpen: (word: string) => Promise<void>; onSkip: () => void }) {
  const [word, setWord] = useState(""), [note, setNote] = useState(""), [busy, setBusy] = useState(false), title = useAsked(), field = useRef<HTMLInputElement>(null);
  const go = async () => {
    if (busy || !word) return;
    setBusy(true); setNote("");
    try { await onOpen(word); } catch (err) { setNote((err as Error).message); setBusy(false); field.current?.focus(); }
  };
  return (
    <section className="ask" aria-labelledby="ask-title">
      <h2 id="ask-title" tabIndex={-1} ref={title}>{file} needs its password</h2>
      <p className="soft">{message} It is used once, in this browser, to open the file. It is not kept. If you reload the page, add the file again.</p>
      <div className="bar">
        <label className="field"><span>Password of the PDF</span><input ref={field} type="password" autoComplete="off" value={word} onChange={(e) => setWord(e.target.value)} onKeyDown={(e) => onEnter(e, () => void go())} /></label>
        <button className="main" type="button" disabled={busy || !word} onClick={() => void go()}>Open it</button><button className="plain" type="button" onClick={onSkip}>Leave it out</button>
      </div>
      {note && <p className="fail" role="alert">{note}</p>}
    </section>
  );
}

const FIELDS = [["date", "Date"], ["words", "Description"], ["amount", "Amount"], ["into", "Money in"], ["out", "Money out"], ["balance", "Balance"]] as const;

/** A table whose headings say nothing. The person names the columns and sees at once what comes out. */
export function Columns({ file, message, table, side, onUse, onSkip }: { file: string; message: string; table: string[][]; side: "bank" | "books"; onUse: (c: Choice) => void; onSkip: () => void }) {
  const [c, setC] = useState(() => guess(table)), [note, setNote] = useState(""), title = useAsked();
  const two = c.amount < 0, wrong = wrongWith(c), top = table.slice(0, 40), columns = Array.from({ length: widthOf(table) }, (_, i) => i);
  const example = (i: number) => { const t = (table.slice(c.head + 1).find((r) => r[i])?.[i] ?? "").slice(0, 24), h = c.head >= 0 ? table[c.head]?.[i] : ""; return `${i + 1}. ${h ? `${h.slice(0, 24)}: ` : ""}${t || "empty"}`; };
  const set = (part: Partial<Choice>) => { setC({ ...c, ...part }); setNote(""); };
  const preview = wrong ? [] : arrange(table, c).slice(0, 6);
  return (
    <section className="ask" aria-labelledby="ask-title">
      <h2 id="ask-title" tabIndex={-1} ref={title}>Say what the columns of {file} are</h2>
      <p className="soft">{message} If you reload the page, add the file again.</p>
      <div className="fields">
        <label className="field"><span>The entries start after</span><select value={c.head} onChange={(e) => set({ head: Number(e.target.value) })}><option value={-1}>nothing, at the first line</option>{top.map((r, i) => <option key={i} value={i}>line {i + 1}: {r.filter(Boolean).join(", ").slice(0, 50)}</option>)}</select></label>
        <label className="field"><span>The amount is in</span><select value={two ? "two" : "one"} onChange={(e) => set(e.target.value === "two" ? { amount: -1 } : { amount: [c.out, c.into, guess(table).amount, 0].find((n) => n! >= 0)!, into: -1, out: -1 })}><option value="one">one column</option><option value="two">two columns, in and out</option></select></label>
        {FIELDS.filter(([k]) => (k === "amount" ? !two : k === "into" || k === "out" ? two : true)).map(([k, label]) => (
          <label key={k} className="field"><span>{label}</span><select value={c[k]} onChange={(e) => set({ [k]: Number(e.target.value) })}><option value={-1}>{k === "balance" || k === "words" ? "not in this file" : "choose a column"}</option>{columns.map((i) => <option key={i} value={i}>{example(i)}</option>)}</select></label>))}
        <label className="field"><span>A date such as 04/05/2026 is</span><select value={c.monthFirst ? "month" : "day"} onChange={(e) => set({ monthFirst: e.target.value === "month" })}><option value="day">4 May</option><option value="month">5 April</option></select></label>
      </div>
      <button className="quiet" type="button" aria-pressed={c.flip} onClick={() => set({ flip: !c.flip })}>Swap money in and out</button>
      {preview.length > 1 && <div className="scroller" tabIndex={0} role="region" aria-label="How the first lines are read"><table className="preview"><thead><tr>{preview[0]!.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{preview.slice(1).map((r, i) => <tr key={i}>{r.map((t, j) => <td key={j}>{t}</td>)}</tr>)}</tbody></table></div>}
      <p className="soft small">{side === "bank" ? "Money into the account has to be a plus here, and money out a minus." : "A payment has to be a minus here, and a receipt a plus."}</p>
      <div className="bar"><button className="main" type="button" disabled={!!wrong} onClick={() => { try { onUse(c); } catch (err) { setNote((err as Error).message); } }}>Use these columns</button><button className="plain" type="button" onClick={onSkip}>Leave the file out</button></div>
      {(wrong || note) && <p className={note ? "fail" : "soft"} role="status">{note || wrong}</p>}
    </section>
  );
}
