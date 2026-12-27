import { useState, type ReactNode } from "react";
import { leftOver, join, monthsOf, partnersOf, sameNames, noteOf, setSettings, agree, toggleAgreed, toggleApart, toggleFixed, toggleWaiting, writeNote, type Account, type Checked, type Job } from "../core/job";
import type { Logo } from "../core/practice";
import { everyLine, search, type Status } from "../core/report";
import { days, type Cause, type Group, type Result } from "../core/reconcile";
import type { Row } from "../core/types";
import { amount, change as signedAmount, day, dayLong, inWords, plural, size } from "../core/words";
import { Bridge } from "./bridge";
import { Field } from "./controls";
import { ProofView } from "./proof";

export type Change = (f: (a: Account) => Account) => void;
export interface Props { client: string; log: Job["log"]; checked: Checked; result: Result; change: Change; logo: Logo | undefined; onLogo: (l: Logo | null) => void }


/** More than this helps nobody, and slows the page down. */
const MOST = 300;
const NUMBERS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];

export function ResultView(props: Props) {
  const { checked, result: r, change } = props, { account } = checked;
  const [picked, setPicked] = useState<string>();
  const left = leftOver(r, account.fixed), real = r.causes.filter((c) => c.kind !== "late"), fixedAll = real.length > 0 && real.every((c) => account.fixed.includes(c.id));
  const few = r.bank.length >= 5 && r.matched < r.bank.length * 0.2, strangers = r.bank.length > 1 && r.books.length > 1 && !r.matched;
  const apartInTime = !!r.short && (r.short.last < r.bank[0]!.date || r.short.first > r.bank.at(-1)!.date), manyMonths = !!checked.bank && monthsOf(account).length > 1;
  const shown = r.causes.slice(0, MOST), hidden = r.causes.length - shown.length;
  const cause = shown.find((c) => c.id === picked) ?? shown[0];
  return (
    <>
      <section id="result" aria-label="Result">
        <div>
          <p className="soft">{dayLong(r.from)} to {dayLong(r.to)}</p>
          <Verdict r={r} left={left} fixedAll={fixedAll} />
          {(few || strangers) && !r.short && <p className="notice bad">{r.matched ? `Only ${r.matched} of ${plural(r.bank.length, "line")}` : "Nothing"} on the statement {r.matched ? "were" : "was"} found in the books. Check that both files are for the same account, and that each is in its own box, before you change anything in the books.</p>}
          {r.turned && <p className="soft" id="turned">Your export writes money in as minus, as many card accounts do, so every amount was turned round to compare it with the bank.</p>}
          {r.twins && <p className="notice">Both files hold exactly the same lines and names. That is normal for books filled from a bank feed. If the export is really a file of the bank, export the books again.</p>}
          {r.short && <p className="notice bad" id="short">{apartInTime && "These two files are for different dates. "}The entries in your export run from {dayLong(r.short.first)} to {dayLong(r.short.last)}, and the statement from {dayLong(r.bank[0]!.date)} to {dayLong(r.bank.at(-1)!.date)}. Export the account again for all of these days, and add the new file above.</p>}
          {r.goesOn && <p className="notice" id="goes-on">Your statements go on to {day(r.goesOn)}. This check stops at {day(r.to)}. {manyMonths ? "Pick another month above to go on." : <button className="plain" type="button" onClick={() => change((a) => setSettings(a, { to: undefined }))}>Check up to {day(r.goesOn)}</button>}</p>}
          {r.monthEnd && <p className="notice" id="month-end">The last line on the statement is from {day(r.to)}, and your books go on after it. Does the statement run to {day(r.monthEnd)}? <button className="plain" type="button" onClick={() => change((a) => setSettings(a, { to: r.monthEnd! }))}>Yes, check up to {day(r.monthEnd)}</button>{(account.settings.booksClosing ?? account.settings.bankClosing) !== undefined && ` The balance you typed is for ${day(r.to)}, so type it again after that.`}</p>}
          {r.quiet.map((q) => <p className="notice" key={q.id}>You said that nothing happened from {dayLong(q.from)} to {dayLong(q.to)}. <button className="plain" type="button" onClick={() => change((a) => toggleAgreed(a, q.id))}>Undo</button></p>)}
          {r.doubts.length > 0 && <div id="doubts"><h3>This can't be proven yet</h3><ul>{r.doubts.map((d) => <li key={d}>{d}</li>)}</ul></div>}
        </div>
        {r.difference !== null && r.causes.length > 0 && r.causes.length <= 12 && <Bridge books={r.booksClosing!} causes={r.causes} bank={r.bankClosing!} picked={cause?.id} onPick={(id) => { setPicked(id); document.getElementById("sides")?.scrollIntoView({ block: "center" }); }} />}
        {r.causes.length > 12 && r.difference !== null && <Bridge books={r.booksClosing!} causes={[]} bank={r.bankClosing!} />}
      </section>
      {r.causes.length > 0 && <section id="causes">
        <h2>{strangers || apartInTime ? "These files do not seem to belong together" : <>{NUMBERS[r.causes.length] ?? r.causes.length} {r.causes.length === 1 ? "cause explains" : "causes explain"} {r.misread || r.causes.some((c) => c.kind === "unexplained") ? "what can be explained" : r.difference === null ? "what differs so far" : "all of it"}</>}</h2>
        {(strangers || apartInTime) && <p className="soft lead">What differs is listed here, but do not add or delete anything until the files are right.</p>}
        {!strangers && !apartInTime && <p className="soft lead">The figure beside each is what the balance in your books changes by once it is put right.</p>}
        <ol className="causes">{shown.map((c) => <CauseLine key={c.id} c={c} wary={strangers || apartInTime} r={r} account={account} change={change} picked={c === cause} onPick={() => setPicked(c.id)} />)}</ol>
        {fixedAll && <p className="notice">All marked as fixed. To prove it, export the account from your software again and add the new file above.</p>}
        {hidden > 0 && <p className="soft">{plural(hidden, "more cause")}. Fix these first, or check a shorter time.</p>}
      </section>}
      {cause && <Sides r={r} cause={cause} />}
      <Together r={r} account={account} change={change} />
      <Loose r={r} change={change} />
      <Every r={r} change={change} />
      <ProofView {...props} />
    </>
  );
}

function Verdict({ r, left, fixedAll }: { r: Result; left: number | null; fixedAll: boolean }) {
  if (left === null) return <><h2 className="verdict">{r.bankClosing === null && r.booksClosing === null ? "Two balances are missing" : "One balance is missing"}</h2><p className="soft lead">{r.bankClosing === null && r.booksClosing === null ? "Type the closing balance printed on the statement, and the balance your software shows on the last day" : r.bankClosing === null ? "Type the closing balance printed on the statement" : "Type the balance your software shows on the last day"}, under Dates, balances and matching above. {r.causes.length ? "What is already known is below." : ""}</p></>;
  if (r.proven) return <><p className="gap ok" id="gap">{size(r.difference!)}</p><h2 className="verdict">{r.difference ? `Proven. The books are this much ${r.difference > 0 ? "higher" : "lower"} than the bank, and every entry behind it is known` : "Proven. The books match the bank"}</h2></>;
  return <><p className="gap" id="gap">{size(left)}</p><h2 className="verdict">{lineOver(r, left, fixedAll)}</h2></>;
}
const lineOver = (r: Result, left: number, fixedAll: boolean) => (left === 0 ? (fixedAll ? "is left once your corrections are in the books" : r.causes.length ? "between them, but there are mistakes that cancel out" : "between the books and the bank") : `is how much ${left > 0 ? "higher" : "lower"} the books are than the bank`);

/** The result in one sentence, for people who hear the page. */
export function spoken({ account, name, result: r }: Checked): string {
  const left = r && leftOver(r, account.fixed);
  if (!r) return "";
  if (left === null) return `${name}: a balance is missing.`;
  const real = r.causes.filter((c) => c.kind !== "late");
  return `${name}, ${dayLong(r.from)} to ${dayLong(r.to)}: ${r.proven ? "proven" : `${size(left!)} ${lineOver(r, left!, real.length > 0 && real.every((c) => account.fixed.includes(c.id)))}`}. ${plural(r.causes.length, "cause")}.`;
}

function CauseLine({ c, wary, r, account, change, picked, onPick }: { c: Cause; /** The files may not belong together, so nothing is said about what to do. */ wary: boolean; r: Result; account: Account; change: Change; picked: boolean; onPick: () => void }) {
  const w = inWords(c), fixed = account.fixed.includes(c.id), pairId = /^(?:amount|sign|date): (.+)$/s.exec(c.id)?.[1];
  const [noting, setNoting] = useState(false), [joining, setJoining] = useState(""), partners = partnersOf(r, c), note = noteOf(account, c);
  const parted = partners || c.key ? account.settings.apart?.find((x) => { const mine = partners?.mine ?? c.key!; return x === mine || x.startsWith(`${mine} + `) || x.endsWith(` + ${mine}`) || x.includes(` + ${mine} + `); }) : undefined;
  const together = () => { if (!partners) return; const other = joining || partners.list[0]!.key; change((a) => (partners.mine.startsWith("bank|") ? join(a, partners.mine, other) : join(a, other, partners.mine))); setJoining(""); };
  const waits = !!c.key && !!account.settings.waiting?.includes(c.key);
  // Buttons that say the same on every line get the line they are about, for people who hear them.
  const about = <span className="unseen">: {w.who}</span>;
  return (
    <li className={fixed ? "fixed" : ""}>
      <button type="button" className="pick" aria-pressed={picked} onClick={onPick}><h3>{w.who}</h3><span>{w.title}. {w.detail}</span>{!wary && <span className="todo">{w.todo}</span>}</button>
      <span className="num">{signedAmount(c.effect)}</span>
      <span className="acts">
        {!wary && c.kind !== "late" && c.kind !== "gap" && c.kind !== "opening" && c.kind !== "unexplained" && <button className="quiet" type="button" aria-label={`${fixed ? "Undo" : "Mark as fixed"}: ${w.who}`} onClick={() => change((a) => toggleFixed(a, c.id))}>{fixed ? "Undo" : "Mark as fixed"}</button>}
        {c.calm && <button className="quiet" type="button" onClick={() => change((a) => toggleAgreed(a, c.id))}>Nothing happened then</button>}
        {pairId && c.kind !== "date" && <button className="plain" type="button" onClick={() => change((a) => toggleApart(a, pairId))}>These are two different payments{about}</button>}
        {c.key && (c.kind === "books" || c.kind === "account" || c.maybe || c.kind === "twice" || c.kind === "transfer") && <button className="plain" type="button" onClick={() => change((a) => toggleWaiting(a, c.key!))}>It is real and has not reached the bank{about}</button>}
        {waits && days(c.books[0]!.date, r.to) >= 0 && c.kind === "late" && <button className="plain" type="button" onClick={() => change((a) => toggleWaiting(a, c.key!))}>Undo: it may be a mistake{about}</button>}
        {parted && <button className="plain" type="button" onClick={() => change((a) => toggleApart(a, parted))}>Undo: put it back with its match{about}</button>}
        {partners && <details className="joiner"><summary>Match it by hand{about}</summary><div className="bar">
          <label className="field"><span>{partners.mine.startsWith("bank|") ? "The entry in the books" : "The line of the bank"} it belongs to</span><select value={joining || partners.list[0]!.key} onChange={(e) => setJoining(e.target.value)}>{partners.list.map((p) => <option key={p.key} value={p.key}>{lineOf(p.row)}</option>)}</select></label>
          <button className="quiet" type="button" onClick={together}>Put them together{about}</button></div></details>}
        {noting || note ? <Field label="Note, printed on the proof" focused={noting} value={note} maxLength={300} onSave={(t) => { change((a) => writeNote(a, c, t)); if (!t.trim()) setNoting(false); return t.trim(); }} /> : <button className="plain" type="button" aria-label={`Add a note: ${w.who}`} onClick={() => setNoting(true)}>Add a note</button>}
      </span>
    </li>
  );
}

/** Both records side by side, around the chosen cause or in full. */
function Sides({ r, cause }: { r: Result; cause: Cause }) {
  const [all, setAll] = useState(false);
  const has = (list: Row[], x: Row) => list.includes(x);
  const span = [...cause.bank, ...cause.books].map((x) => x.date).sort(), from = span[0], to = span.at(-1);
  if (!from && !all) return null;
  const cut = (rows: Row[]) => (all || !from ? rows : rows.filter((x) => days(x.date, x.date < from ? from : x.date > to! ? to! : x.date) <= 3));
  const side = (title: string, name: "bank" | "books", rows: Row[], marks: Row[]) => {
    const list = [...cut(rows), ...marks.filter((m) => !rows.includes(m))];
    return (
      <div className={name}><h3>{title}</h3>
        {!marks.length && <p className="hole">Nothing here for this one</p>}
        <ul aria-label={title}>{list.map((x, i) => <li key={i} className={has(marks, x) ? "hit" : ""}><span>{day(x.date)}</span><span>{x.description}</span><span className="num">{amount(x.amount)}</span></li>)}</ul>
      </div>
    );
  };
  return (
    <section id="sides" aria-label="Both records side by side">
      {side("On the statement", "bank", r.bank, cause.bank)}
      {side("In the books", "books", r.books, cause.books)}
      <button className="plain" type="button" onClick={() => setAll(!all)}>{all ? "Show only the days around it" : `Show all ${r.bank.length + r.books.length} lines`}</button>
    </section>
  );
}

const lineOf = (x: Row) => `${day(x.date)}, ${x.description}, ${amount(x.amount)}`;
/** The same on the page, where a minus may not end up on another line than its figure. */
const OneLine = ({ x }: { x: Row }) => <p>{day(x.date)}, {x.description}, <span className="whole">{amount(x.amount)}</span></p>;
function Matches({ list, children }: { list: Group[]; children: (g: Group) => ReactNode }) {
  return (
    <ul>{list.map((g) => (
      <li key={g.id}>
        <div className="bank"><h3>On the statement</h3>{g.bank.map((x, i) => <OneLine key={i} x={x} />)}</div>
        <div className="books"><h3>In the books</h3>{g.books.map((x, i) => <OneLine key={i} x={x} />)}</div>
        <div className="asks">{children(g)}</div>
      </li>))}</ul>
  );
}

/** Lines that were put together without being one to one, or that lie far apart. The unsure ones need a yes before anything is proven. */
function Together({ r, account, change }: { r: Result; account: Account; change: Change }) {
  const apart = account.settings.apart ?? [], unsure = r.groups.filter((g) => !g.sure);
  // Opens by itself when there is something to answer, and then stays as the person leaves it.
  const [open, setOpen] = useState(false), [asked, setAsked] = useState(0);
  if (!r.groups.length && !apart.length) return null;
  if (unsure.length > asked) { setAsked(unsure.length); setOpen(true); }
  return (
    <details id="together" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{r.groups.length ? `${plural(r.groups.length, "match", "matches")} of several lines, or some days apart${unsure.length ? `. ${unsure.length} need${unsure.length === 1 ? "s" : ""} your yes` : ""}` : "Matches you took apart"}</summary>
      {unsure.length > 1 && <button className="quiet" type="button" onClick={() => change((a) => agree(a, unsure.map((g) => g.id)))}>They all belong together</button>}
      <Matches list={[...unsure, ...r.groups.filter((g) => g.sure)].slice(0, MOST)}>{(g) => <>
        {!g.sure && <button className="quiet" type="button" onClick={() => change((a) => agree(a, [g.id]))}>They belong together<span className="unseen">: {lineOf(g.bank[0]!)}</span></button>}
        <button className="plain" type="button" onClick={() => change((a) => toggleApart(a, g.id))}>{g.hand ? "Undo: you put these together" : "They do not belong together"}<span className="unseen">: {lineOf(g.bank[0]!)}</span></button>
        {!g.sure && g.bank.length === 1 && g.books.length === 1 && <button className="plain" type="button" onClick={() => change((a) => sameNames(a, g.bank[0]!.description, g.books[0]!.description))}>Always treat these names as one payee<span className="unseen">: {g.bank[0]!.description}</span></button>}
      </>}</Matches>
      {apart.length > 0 && <button className="plain" type="button" onClick={() => change((a) => setSettings(a, { apart: [] }))}>Put {plural(apart.length, "match", "matches")} you took apart back together</button>}
    </details>
  );
}

function Loose({ r, change }: { r: Result; change: Change }) {
  if (!r.loose.length) return null;
  return (
    <details id="loose">
      <summary>{plural(r.loose.length, "line")} matched by amount and date, with names that differ</summary>
      <Matches list={r.loose.slice(0, MOST)}>{(g) => <>
        <button className="plain" type="button" onClick={() => change((a) => sameNames(a, g.bank[0]!.description, g.books[0]!.description))}>Always treat these names as one payee<span className="unseen">: {g.bank[0]!.description}</span></button>
        <button className="plain" type="button" onClick={() => change((a) => toggleApart(a, g.id))}>They do not belong together<span className="unseen">: {lineOf(g.bank[0]!)}</span></button>
      </>}</Matches>
    </details>
  );
}

const STATUSES: Status[] = ["Matched", "To confirm", "To fix", "Not at the bank yet", "From another month"];
/** Every line of the period with what was made of it, to search through and to take apart. */
function Every({ r, change }: { r: Result; change: Change }) {
  const [open, setOpen] = useState(false), [words, setWords] = useState(""), [chosen, setStatus] = useState<Status | "">("");
  // A choice that has no lines any more counts as all of them.
  const all = open ? everyLine(r) : [], status = all.some((e) => e.status === chosen) ? chosen : "", found = search(all, words, status);
  return (
    <details id="every" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Every line, and why it was matched</summary>
      {open && <>
        <div className="bar">
          <label className="field"><span>Name, date or amount</span><input type="search" value={words} autoComplete="off" onChange={(e) => setWords(e.target.value)} /></label>
          <label className="field"><span>Show</span><select value={status} onChange={(e) => setStatus(e.target.value as Status | "")}><option value="">All {all.length}</option>{STATUSES.filter((s) => all.some((e) => e.status === s)).map((s) => <option key={s} value={s}>{s} ({all.filter((e) => e.status === s).length})</option>)}</select></label>
        </div>
        <p className="soft" role="status">{found.length > MOST ? `The first ${MOST} of ${found.length}. Search to see others.` : `${found.length} of ${all.length}`}</p>
        <ul>{found.slice(0, MOST).map((e, i) => (
          <li key={i}>
            <div className="bank"><h3>On the statement</h3>{e.bank.length ? e.bank.map((x, j) => <OneLine key={j} x={x} />) : <p className="soft">Nothing</p>}</div>
            <div className="books"><h3>In the books</h3>{e.books.length ? e.books.map((x, j) => <OneLine key={j} x={x} />) : <p className="soft">Nothing</p>}</div>
            <div><p className={e.status === "Matched" ? "ok" : ""}>{e.status}</p><p className="soft">{e.why}</p>{e.id && <button className="plain" type="button" onClick={() => change((a) => toggleApart(a, e.id!))}>Take them apart<span className="unseen">: {lineOf((e.bank[0] ?? e.books[0])!)}</span></button>}</div>
          </li>))}</ul>
      </>}
    </details>
  );
}
