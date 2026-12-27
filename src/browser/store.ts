import { newPractice, toPractice, type Practice } from "../core/practice";

/**
 * Keeps the work in this browser (IndexedDB) and tells React when it changes.
 *
 * A change is shown at once and waits in a list until it is stored. Storing happens in one database step that first
 * looks whether another tab stored something newer. If so, the waiting changes are made again on top of that, so two
 * tabs, or a save that failed, never cost anyone their work.
 */
export interface State {
  app: App;
  /** False when the last change could not be kept, for example in private windows. */
  keeps: boolean;
  /** True when saved work could not be opened. Nothing is written over it then. */
  unopened: boolean;
  /** True when this view never allows storage, for example a sandboxed frame. Nothing was ever saved here. */
  blocked: boolean;
}
type App = Practice;
type Change = (app: App) => App;
interface Waiting { change: Change; after: App; replaces: boolean }
interface Stored { app: App; revision: string | undefined }

// Another name here would lose the work people have saved.
const DB = "spot-the-penny", TABLE = "app";
const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
export const today = () => local(new Date());
const freshApp = (): App => newPractice(crypto.randomUUID());

let state: State | null = null;
const listeners = new Set<() => void>();
const set = (next: State) => { state = next; for (const f of listeners) f(); };

/** For useSyncExternalStore. The state is null until saved work has been read. */
export const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const getState = () => state;

/** What this tab last saw in the database, and its changes since. */
let stored: Stored;
let waiting: Waiting[] = [];
let channel: BroadcastChannel | null = null;

let db: Promise<IDBDatabase> | null = null;
const open = () =>
  (db ??= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(TABLE);
    r.onsuccess = () => { r.result.onclose = () => { db = null; }; resolve(r.result); };
    r.onerror = () => { db = null; reject(r.error); };
  }));

/** Work of another version is checked like a backup. */
const usable = (saved: { version: number }): App => (saved.version === 1 ? (saved as App) : toPractice(saved));

async function read(): Promise<Stored | null> {
  const d = await open();
  return new Promise((resolve, reject) => {
    const t = d.transaction(TABLE), app = t.objectStore(TABLE).get("app"), revision = t.objectStore(TABLE).get("revision");
    t.oncomplete = () => {
      // Work that cannot be read counts as not opened, and is left alone.
      try { resolve(app.result ? { app: usable(app.result), revision: revision.result as string | undefined } : null); } catch (err) { reject(err as Error); }
    };
    t.onerror = t.onabort = () => reject(t.error);
  });
}

/** The first visit. The empty client is stored at once, unless another tab was sooner, so that all tabs work on the same one. */
async function begin(): Promise<Stored> {
  const d = await open(), mine: Stored = { app: freshApp(), revision: crypto.randomUUID() };
  return new Promise((resolve, reject) => {
    const t = d.transaction(TABLE, "readwrite"), table = t.objectStore(TABLE), app = table.get("app"), revision = table.get("revision");
    revision.onsuccess = () => { if (!app.result) { table.put(mine.app, "app"); table.put(mine.revision, "revision"); } };
    t.oncomplete = () => { try { resolve(app.result ? { app: usable(app.result), revision: revision.result as string | undefined } : mine); } catch (err) { reject(err as Error); } };
    t.onerror = t.onabort = () => reject(t.error);
  });
}

/** Makes the waiting changes again on newer work from another tab. A change to something that is gone there is dropped. */
function rebase(onto: Stored): App {
  const { app } = onto;
  for (let i = 0, last = app; i < waiting.length; i++) {
    try { last = waiting[i]!.change(last); } catch { /* dropped */ }
    waiting[i]!.after = last;
  }
  stored = onto;
  return shown();
}

/** Stores the waiting changes in one database step, so no other tab can get in between. */
async function write(): Promise<void> {
  const d = await open(), count = waiting.length, replaces = waiting.some((w) => w.replaces);
  const revision = crypto.randomUUID();
  await new Promise<void>((resolve, reject) => {
    const t = d.transaction(TABLE, "readwrite"), table = t.objectStore(TABLE);
    let next: App;
    const put = () => {
      next = waiting[count - 1]!.after;
      table.put(next, "app");
      table.put(revision, "revision");
    };
    t.oncomplete = () => { stored = { app: next, revision }; resolve(); };
    t.onerror = t.onabort = () => reject(t.error);
    // Replacing everything does not depend on what was there, which may be unreadable.
    if (replaces) return put();
    const now = table.get("revision");
    now.onsuccess = () => {
      if (now.result === stored.revision) return put();
      const newer = table.get("app");
      newer.onsuccess = () => { if (newer.result) rebase({ app: usable(newer.result), revision: now.result as string }); put(); };
    };
  });
  waiting = waiting.slice(count);
}

// Reading and storing take turns.
let turn: Promise<void> = Promise.resolve();
const inTurn = (f: () => Promise<void>) => (turn = turn.then(f));

const shown = () => waiting.at(-1)?.after ?? stored.app;

async function flush() {
  if (!waiting.length) return;
  // One failed save must not end saving: the change keeps waiting and the next one tries again.
  try {
    await write();
    set({ app: shown(), keeps: true, unopened: false, blocked: false });
    channel?.postMessage("saved");
  } catch {
    set({ ...state!, app: shown(), keeps: false });
  }
}

async function readAgain() {
  if (state!.unopened) return; // the banner asks for a reload, and what is on screen would be lost here
  try {
    const found = await read();
    if (found && found.revision !== stored.revision) set({ ...state!, app: rebase(found) });
  } catch { /* what is on screen stays, and the next save looks again */ }
}

let started: Promise<void> | null = null;
/** Loads saved work, once per page. */
export const start = () => (started ??= inTurn(load));

async function load() {
  try {
    channel = new BroadcastChannel(DB);
    channel.onmessage = () => void inTurn(readAgain);
  } catch { /* one tab at a time then */ }
  try {
    stored = (await read().catch(() => read())) ?? (await begin().catch(() => ({ app: freshApp(), revision: undefined })));
    set({ app: stored.app, keeps: true, unopened: false, blocked: false });
  } catch (err) {
    // Saved work may still be there, so nothing is written over it from here.
    stored = { app: freshApp(), revision: undefined };
    set({ app: stored.app, keeps: false, unopened: true, blocked: (err as Error).name === "SecurityError" });
  }
}

/** Shows a change at once, then stores it. The change can run a second time, on newer work from another tab. */
export function change(f: Change): Promise<void> {
  // The base is the newest work there is: while a save is merging another tab's, the screen is a moment behind.
  const after = f(state!.unopened ? state!.app : shown());
  if (state!.unopened) { set({ ...state!, app: after }); return Promise.resolve(); }
  waiting.push({ change: f, after, replaces: false });
  set({ ...state!, app: after });
  return inTurn(flush);
}

/** Starting again is a clear choice to replace what was stored. */
function replaceApp(app: App): Promise<void> {
  waiting.push({ change: () => app, after: app, replaces: true });
  set({ ...state!, app, unopened: false });
  return inTurn(flush);
}
export const startAgain = () => replaceApp(freshApp());
