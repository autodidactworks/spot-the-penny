import { isEmpty, monthStates, newJob, toJob, nameOf, type Job, type MonthState } from "./job";

/** A picture in JPEG format, for the top of the proof. */
export interface Logo { /** Base64. */ data: string; width: number; height: number }
/** Everything this browser holds: the clients of one bookkeeper. */
export interface Practice { version: 1; clients: Job[]; logo?: Logo }

export const newPractice = (id: string): Practice => ({ version: 1, clients: [newJob(id)] });
export const clientOf = (p: Practice, id: string | null) => p.clients.find((c) => c.id === id) ?? null;
/** Nothing was done with this client yet. */
export const isUnused = (j: Job) => isEmpty(j) && !j.client && j.accounts.length < 2;

/** Changes one client. Throws when it is gone, for example deleted in another tab. */
export function changeClient(p: Practice, id: string, f: (j: Job) => Job): Practice {
  if (!clientOf(p, id)) throw new Error("This client was deleted, so nothing was changed.");
  return { ...p, clients: p.clients.map((c) => (c.id === id ? f(c) : c)) };
}
export const addClient = (p: Practice, id: string, name = ""): Practice => ({ ...p, clients: [...p.clients, { ...newJob(id), client: name }] });
/** There is always one client, so removing the last one leaves an empty one with the given id. */
export const removeClient = (p: Practice, id: string, fresh: string): Practice => { const clients = p.clients.filter((c) => c.id !== id); return { ...p, clients: clients.length ? clients : [newJob(fresh)] }; };
export const setLogo = (p: Practice, logo: Logo | null): Practice => { const { logo: _, ...rest } = p; return logo ? { ...rest, logo } : rest; };

const NOT = "This is not a backup from this tool, or it is damaged.";
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isLogo = (l: unknown): l is Logo => isRecord(l) && typeof l.data === "string" && l.data.length < 2_000_000 && /^[\w+/]+=*$/.test(l.data) && [l.width, l.height].every((n) => Number.isInteger(n) && (n as number) > 0 && (n as number) < 5000);

/** A backup, or saved work. Throws when any part is wrong. */
export function toPractice(saved: unknown): Practice {
  if (!isRecord(saved) || saved.version !== 1 || !Array.isArray(saved.clients) || !saved.clients.length || (saved.logo !== undefined && !isLogo(saved.logo))) throw new Error(NOT);
  const clients = saved.clients.map(toJob);
  if (new Set(clients.map((c) => c.id)).size !== clients.length) throw new Error(NOT);
  return { version: 1, clients, ...(saved.logo ? { logo: saved.logo as Logo } : {}) };
}
export function readBackup(text: string): Practice {
  let saved: unknown;
  try { saved = JSON.parse(text); } catch (cause) { throw new Error(NOT, { cause }); }
  return toPractice(saved);
}
/** One client, or all of them. */
export const writeBackup = (p: Practice, only?: string) => JSON.stringify({ ...p, clients: only ? p.clients.filter((c) => c.id === only) : p.clients });

/** The clients in a backup that would take the place of one that is here and not the same. */
export const wouldReplace = (p: Practice, backup: Practice): Job[] => p.clients.filter((c) => { const other = clientOf(backup, c.id); return other && !isUnused(c) && JSON.stringify(other) !== JSON.stringify(c); });
/** Puts the clients of a backup next to those that are here. One that is here already is replaced. */
export function openBackup(p: Practice, backup: Practice): Practice {
  const kept = p.clients.filter((c) => !isUnused(c)).map((c) => clientOf(backup, c.id) ?? c), ids = new Set(kept.map((c) => c.id));
  const logo = p.logo ?? backup.logo;
  return { version: 1, clients: [...kept, ...backup.clients.filter((c) => !ids.has(c.id))], ...(logo ? { logo } : {}) };
}

export interface BoardRow { id: string; client: string; accounts: { id: number; name: string; months: MonthState[] }[]; open: number }
const known = new WeakMap<Job, MonthState[][]>();
const statesOf = (c: Job, i: number) => { const have = known.get(c) ?? c.accounts.map((_, n) => monthStates(c, n)); known.set(c, have); return have[i]!; };
/** Every client with every month, for the first page. `open` counts the months that still need work. */
export const board = (p: Practice): BoardRow[] => p.clients.map((c) => {
  const accounts = c.accounts.map((a, i) => ({ id: a.id, name: nameOf(a, i), months: statesOf(c, i) }));
  return { id: c.id, client: c.client || "Client without a name", accounts, open: accounts.reduce((n, a) => n + a.months.filter((m) => m.state !== "Proven").length, 0) };
});
