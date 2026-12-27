import { useRef, useState } from "react";
import { canSwap, clearEnd, chooseLedger, removeLedgers, removeStatement, setSettings, swapStatement, type Account, type Checked } from "../core/job";
import { typedPounds } from "../core/money";
import { amount, day, plural, size } from "../core/words";
import { isDate } from "../core/dates";
import { DeleteButton, DropBox, Field, FilePicker, LEDGER_FILES, STATEMENT_FILES } from "./controls";

export interface FileActions { change: (f: (a: Account) => Account) => void; /** Both say whether every file was taken, or raised a question about itself. */ statements: (files: File[]) => Promise<boolean>; ledger: (files: File[]) => Promise<boolean> }

export function AccountFiles({ checked, actions, busy }: { checked: Checked; actions: FileActions; busy: string }) {
  const a = checked.account, ledger = a.ledgers[a.chosen];
  return (
    <section aria-label="Files" id="files" className={checked.result ? "filled" : ""} aria-busy={!!busy}>
      <DropBox id="bank-box" className="drop bank" onFiles={(f) => void actions.statements(f)}>
        <h2>The bank statement</h2>
        {a.statements.length ? (
          <ul>{a.statements.map((s, i) => (
            <li key={i}><span><b>{s.file}</b><small>{s.rows.length ? `${day(s.rows[0]!.date)} to ${day(s.rows.at(-1)!.date)}, ${plural(s.rows.length, "line")}. ` : ""}{s.check.status === "matched" ? "Adds up" : s.check.status === "mismatch" ? "Does not add up by itself" : "Not enough balances to prove it"}</small>{s.notes?.map((n) => <small key={n}>{n}</small>)}</span>
              {canSwap(s) && <button className="plain" type="button" aria-label={`Swap money in and out in ${s.file}`} onClick={() => actions.change((x) => swapStatement(x, i))}>Swap in and out</button>}
              <DeleteButton label={`Remove ${s.file}`} onDelete={() => actions.change((x) => removeStatement(x, i))}>Remove</DeleteButton></li>
          ))}</ul>
        ) : <p className="soft">PDF, CSV, Excel, OFX, QIF, MT940 or CAMT.053 from a UK bank. Add as many months as you like. It is read here in your browser and never uploaded.</p>}
        <FilePicker id="statements" className="quiet" accept={STATEMENT_FILES} multiple onFiles={(f) => void actions.statements(f)}>{a.statements.length ? "Add another" : "Choose files"}</FilePicker>
        <Paste what="the statement" onUse={(f) => actions.statements([f])} />
      </DropBox>
      <DropBox id="books-box" className="drop books" onFiles={(f) => void actions.ledger(f)}>
        <h2>The same account in the books</h2>
        {ledger ? (
          <ul><li><span><b>{ledger.file}</b><small>{plural(ledger.rows.length, "entry", "entries")}{ledger.account ? `, ${ledger.account}` : ""}</small></span>
            <DeleteButton label={`Remove ${ledger.file}`} onDelete={() => actions.change(removeLedgers)}>Remove</DeleteButton></li></ul>
        ) : <p className="soft">Excel or CSV, with a line for each entry in the bank account.{a.first && " The first export is still kept, so that the proof can list what was put right. It goes when you delete the client."}</p>}
        {a.ledgers.length > 1 && <label className="field"><span>{a.ledgers.every((l) => /dates read as/.test(l.account ?? "")) ? "How this file writes its dates" : "What to check in this file"}</span>
          <select value={a.chosen} onChange={(e) => { const n = Number(e.target.value); actions.change((x) => chooseLedger(x, n)); }}>{a.ledgers.map((l, i) => <option key={i} value={i}>{l.account ?? `Account ${i + 1}`} ({plural(l.rows.length, "entry", "entries")})</option>)}</select></label>}
        <FilePicker id="ledger" className="quiet" accept={LEDGER_FILES} onFiles={(f) => void actions.ledger(f)}>{ledger ? "Replace the export" : "Choose a file"}</FilePicker>
        <Paste what="the books" onUse={(f) => actions.ledger([f])} />
        {!ledger && <details><summary>Where to find it</summary>
          <p><b>Xero:</b> Accounting or Reporting, then the Account Transactions report. Pick the bank account and the dates, then export to Excel.</p>
          <p><b>QuickBooks Online:</b> Reports, then Transaction Detail by Account or General Ledger. Pick the bank account and the dates, then export to Excel.</p>
          <p><b>Anything else:</b> a file with a date, a description, and the amount for each entry. A running balance or a closing balance helps.</p>
          <p className="soft">Menus move from time to time. The name of the report is what to look for.</p></details>}
      </DropBox>
      {(checked.bank || ledger) && <Fine checked={checked} actions={actions} />}
    </section>
  );
}

/** Rows copied out of a spreadsheet, for people who have no file. */
function Paste({ what, onUse }: { what: string; onUse: (f: File) => Promise<boolean> }) {
  const [text, setText] = useState(""), [open, setOpen] = useState(false), [busy, setBusy] = useState(false), top = useRef<HTMLElement>(null);
  // Rows that were refused stay, so they can be corrected here.
  const use = async () => { setBusy(true); const taken = await onUse(new File([text], "Pasted rows.csv", { type: "text/csv" })); setBusy(false); if (taken) { setText(""); setOpen(false); top.current?.focus({ preventScroll: true }); } };
  return (
    <details className="paste" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}><summary ref={top}>Paste rows instead</summary>
      <label className="field"><span>Rows of {what}, copied from a spreadsheet</span><textarea rows={4} spellCheck={false} value={text} placeholder={"Date\tDescription\tAmount"} onChange={(e) => setText(e.target.value)} /></label>
      <button className="quiet" type="button" disabled={busy || !text.trim()} onClick={() => void use()}>Use these rows</button>
    </details>
  );
}

const NOT_MONEY = "Type an amount in pounds, such as 1,250.40, or -1,250.40 when it is overdrawn.";

/** Dates and balances. Open by itself when the result cannot be worked out without them. */
function Fine({ checked: { account: a, bank, result, name }, actions }: { checked: Checked; actions: FileActions }) {
  const rows = bank?.rows, from = a.settings.from ?? result?.from ?? rows?.[0]?.date ?? "", to = a.settings.to ?? result?.to ?? rows?.at(-1)?.date ?? "";
  const setDate = (side: "from" | "to") => (text: string) => {
    if (!text) { actions.change((x) => (side === "to" ? clearEnd(x) : setSettings(x, { from: undefined }))); return (side === "from" ? result?.from : result?.to) ?? ""; }
    if (!isDate(text) || (side === "from" ? text > to : text < from)) return null;
    actions.change((x) => setSettings(x, { [side]: text }));
    return text;
  };
  const setBalance = (key: "bankClosing" | "booksClosing") => (text: string) => {
    if (!text.trim()) { actions.change((x) => setSettings(x, { [key]: undefined })); return ""; }
    // A sign may stand at either end, and nowhere else.
    const m = /^([-−+(])?\s*£?\s*([-−+])?\s*(\d[\d,.]*)\s*\)?\s*(od|dr|cr|[-−+])?$/i.exec(text.trim()), minus = !!m && (/[-−(]/.test(`${m[1] ?? ""}${m[2] ?? ""}`) || /^(od|dr|[-−])$/i.test(m[4] ?? ""));
    const n = !m ? null : /^0+(\.0*)?$/.test(m[3]!) ? 0 : typedPounds(m[3]!);
    if (n === null) return null;
    const pence = minus ? -n : n;
    actions.change((x) => setSettings(x, { [key]: pence }));
    return amount(pence);
  };
  const typed = (n: number | undefined) => (n === undefined ? "" : amount(n));
  const needed = !!result && (result.bankClosing === null || result.booksClosing === null);
  // Opens by itself when a balance is needed, and does not shut while the person is typing there.
  const [open, setOpen] = useState(needed), [asked, setAsked] = useState(needed);
  if (needed !== asked) { setAsked(needed); if (needed) setOpen(true); }
  const card = !!result?.turned || a.statements.some((s) => s.notes?.some((n) => /spending/.test(n)));
  return (
    <details id="fine" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Dates, balances and matching</summary>
      <div className="fields">
        <Field label="Account name" value={a.name} placeholder={name} maxLength={60} onSave={(t) => { const n = t.trim(); actions.change((x) => ({ ...x, name: n })); return n; }} />
        {rows?.length ? <><Field label="From" type="date" wrong="The first day has to come before the last." value={from} onSave={setDate("from")} /><Field label="To" type="date" wrong="The last day has to come after the first." value={to} onSave={setDate("to")} /></> : null}
        {bank && (bank.closing === null || a.settings.bankClosing !== undefined) && <Field label="Closing balance on the statement" wrong={NOT_MONEY} placeholder="£0.00" value={typed(a.settings.bankClosing)} onSave={setBalance("bankClosing")} />}
        {a.ledgers.length > 0 && <Field label="Balance your software shows on the last day" wrong={NOT_MONEY} placeholder={amount(result?.booksClosing ?? 0)} value={typed(a.settings.booksClosing)} onSave={setBalance("booksClosing")} />}
      </div>
      {card && bank?.closing === null && <p className="soft">This looks like a card. Type what is owed on the statement with a minus in front, such as -227.42.</p>}
      <div className="fields">
        <label className="field"><span>Days between bank and books that need no question</span><select value={a.settings.near ?? 5} onChange={(e) => { const near = Number(e.target.value); actions.change((x) => setSettings(x, { near: near === 5 ? undefined : near })); }}>{Array.from({ length: 10 }, (_, i) => <option key={i} value={i + 1}>{plural(i + 1, "day")}{i === 4 ? ", as usual" : ""}</option>)}</select></label>
      </div>
      {!!a.settings.names?.length && <div id="names"><p>Names that are one payee, because you said so</p><ul>{a.settings.names.map((n) => <li key={n}><span>{n}</span><button className="plain" type="button" aria-label={`Forget that ${n}`} onClick={() => actions.change((x) => setSettings(x, { names: (x.settings.names ?? []).filter((m) => m !== n) }))}>Forget it</button></li>)}</ul></div>}
      {bank && bank.opening !== null && <p className="soft">The statements open at {bank.opening < 0 ? "minus " : ""}{size(bank.opening)}{bank.closing !== null && ` and close at ${bank.closing < 0 ? "minus " : ""}${size(bank.closing)}`}. An overdrawn balance has a minus in front.</p>}
    </details>
  );
}
