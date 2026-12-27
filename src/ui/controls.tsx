import { useEffect, useId, useRef, useState } from "react";

/**
 * Text being typed. It is handed on when the browser says the value is final: on leaving the field, on Enter, and when a
 * date is picked. React's own onChange runs on every key, so this listens to the browser's change event instead.
 */
export function Field({ label, value, onSave, wrong, focused = false, ...rest }: { label: string; value: string; /** Returns the text to show, or null when what was typed is no good. */ onSave: (text: string) => string | null; /** What to say then. */ wrong?: string; /** The person just asked for this field. */ focused?: boolean } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const [text, setText] = useState(value), [seen, setSeen] = useState(value), [bad, setBad] = useState(false), id = useId();
  if (value !== seen) { setSeen(value); setText(value); setBad(false); }
  const ref = useRef<HTMLInputElement>(null), latest = useRef(onSave);
  useEffect(() => { latest.current = onSave; });
  const first = useRef(focused);
  useEffect(() => { if (first.current) ref.current!.focus(); }, []);
  useEffect(() => {
    const el = ref.current!, done = () => { const kept = latest.current(el.value); setBad(kept === null); if (kept !== null) setText(kept); };
    el.addEventListener("change", done);
    return () => el.removeEventListener("change", done);
  }, []);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} autoComplete="off" {...rest} ref={ref} value={text} aria-invalid={bad || undefined} aria-describedby={bad ? `${id}w` : undefined} onChange={(e) => setText(e.target.value)} />
      {bad && <p className="fail" id={`${id}w`} role="alert">{wrong} {value && "What was there before still counts."}</p>}
    </div>
  );
}

/**
 * Enter in a field does what its button does. There are no <form> elements in this tool: a page inside a sandboxed
 * frame may not submit forms, and the browser then drops the click without a word.
 */
export const onEnter = (e: React.KeyboardEvent, act: () => void) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) act(); };

/** Two separate clicks for anything that deletes. The second half of a double click does not count, nor does a key held down. */
export function DeleteButton({ children, onDelete, label, sure = "Click again to confirm", ...rest }: { children: string; onDelete: () => void; /** What the second click will do, when more goes than one would expect. */ sure?: string; /** For screen readers, when the text alone does not say what is deleted. */ label?: string; id?: string }) {
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!asked) return;
    const t = setTimeout(() => setAsked(false), 8000);
    return () => clearTimeout(t);
  }, [asked]);
  const click = (e: React.MouseEvent) => { if (asked && e.detail > 1) return; setAsked(!asked); if (asked) onDelete(); };
  return <><button className="plain" type="button" {...rest} aria-label={label && (asked ? `Click again: ${label}` : label)} onKeyDown={(e) => { if (e.repeat) e.preventDefault(); }} onClick={click}>{asked ? sure : children}</button><span className="unseen" role="status">{asked ? sure : ""}</span></>;
}

/** A label that opens the file window, with the real input next to it for the keyboard. */
export function FilePicker({ id, className, accept, multiple, onFiles, children }: { id: string; className: string; accept: string; multiple?: boolean; onFiles: (files: File[]) => void; children: React.ReactNode }) {
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = ""; // so the same file can be picked again
    if (files.length) onFiles(files);
  };
  return <><input type="file" className="file" id={id} accept={accept} multiple={multiple} onChange={pick} /><label className={className} htmlFor={id}>{children}</label></>;
}
export const STATEMENT_FILES = ".pdf,.csv,.txt,.tsv,.xlsx,.xlsm,.ofx,.qfx,.qbo,.qif,.sta,.mt940,.940,.xml,application/pdf,text/csv,text/plain";
export const LEDGER_FILES = ".csv,.xlsx,.xlsm,.xls,.txt,.tsv,.qif,.ofx,.qbo,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Files dropped anywhere on this box. */
export function DropBox({ id, className, onFiles, children }: { id: string; className: string; onFiles: (files: File[]) => void; children: React.ReactNode }) {
  const [over, setOver] = useState(false);
  return (
    <div id={id} className={`${className} ${over ? "over" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); const files = [...e.dataTransfer.files]; if (files.length) onFiles(files); }}>
      {children}
    </div>
  );
}

/** A file dropped beside a box would make the browser leave the page to show it. */
export function useNoStrayDrops() {
  useEffect(() => {
    const stop = (e: DragEvent) => e.preventDefault();
    window.addEventListener("dragover", stop); window.addEventListener("drop", stop);
    return () => { window.removeEventListener("dragover", stop); window.removeEventListener("drop", stop); };
  }, []);
}

/** When the button that had the keyboard is gone, the line that took the place of its own takes over, or else the heading of its section. Otherwise the keyboard starts again at the top of the page. */
export function useKeptFocus() {
  useEffect(() => {
    let had: Element | null = null, home: string[] = [], list: Element | null = null, place = 0;
    const note = (e: FocusEvent) => { had = e.target as Element; home = []; for (let el = had.parentElement; el; el = el.parentElement) if (el.id) home.push(el.id); const li = had.closest("li"); list = li?.parentElement ?? null; place = li && list ? [...list.children].indexOf(li) : 0; };
    const watch = new MutationObserver(() => {
      if (!had || had.isConnected || document.activeElement !== document.body) return;
      had = null;
      const line = list?.isConnected ? list.children[Math.min(place, list.children.length - 1)]?.querySelector<HTMLElement>("button, a, summary, input, select") : null;
      if (line) { line.focus({ preventScroll: true }); return; }
      const heading = home.map((id) => document.getElementById(id)?.querySelector<HTMLElement>("summary, h1, h2")).find(Boolean) ?? document.querySelector<HTMLElement>("#tool h1");
      if (heading && heading.tagName !== "SUMMARY") heading.tabIndex = -1;
      heading?.focus({ preventScroll: true });
    });
    document.addEventListener("focusin", note);
    watch.observe(document.body, { childList: true, subtree: true });
    return () => { document.removeEventListener("focusin", note); watch.disconnect(); };
  }, []);
}
