import { nameOf, type Account, type Job } from "./job";
import type { Settings } from "./reconcile";
import { amount, dayLong, plural } from "./words";

/** The oldest entries go when there are more. */
export const MOST = 500;

/** The lines inside the id of a cause or a match, as a person would name them. */
export function linesIn(id: string): string[] {
  return [...id.matchAll(/(bank|books)\|(\d{4}-\d\d-\d\d)\|(-?\d+)\|([\s\S]*?)\|\d+(?= \+ (?:bank|books)\||$)/g)].map((m) => `${m[4]} ${amount(Number(m[3]))} of ${dayLong(m[2]!)} (${m[1] === "bank" ? "bank" : "books"})`);
}
const named = (id: string) => linesIn(id).join(" with ") || (id.startsWith("opening") ? "the difference at the start" : "a line");

const gained = (was: string[] = [], now: string[] = []) => now.filter((x) => !was.includes(x));

/** What one change did to one account, in words. Which days are on screen is not a decision, so it is left out. */
function ofAccount(was: Account, now: Account): string[] {
  const out: string[] = [];
  if (was.name !== now.name && now.name) out.push(`Named the account ${now.name}`);
  for (const s of now.statements) if (!was.statements.includes(s) && !was.statements.some((x) => x.file === s.file && x.rows.length === s.rows.length)) out.push(`Added the statement ${s.file}, ${plural(s.rows.length, "line")}`);
  for (const s of was.statements) if (!now.statements.some((x) => x.file === s.file && x.rows.length === s.rows.length)) out.push(`Removed the statement ${s.file}`);
  now.statements.forEach((s, i) => { const x = was.statements[i]; if (x && x !== s && x.file === s.file && x.rows.length === s.rows.length && x.rows[0]!.amount === -s.rows[0]!.amount) out.push(`Swapped money in and out in ${s.file}`); });
  if (was.ledgers !== now.ledgers) out.push(now.ledgers.length ? `${was.ledgers.length ? "Replaced the export of the books with" : "Added the books,"} ${now.ledgers[0]!.file}, ${plural(now.ledgers[now.chosen]?.rows.length ?? 0, "entry", "entries")}` : "Removed the export of the books");
  else if (was.chosen !== now.chosen) out.push(`Chose ${now.ledgers[now.chosen]?.account ?? `account ${now.chosen + 1}`} in the export`);
  const a = was.settings, b = now.settings, sameEnd = a.to === b.to && was.statements === now.statements && was.ledgers === now.ledgers;
  const list = (key: "joined" | "apart" | "agreed" | "waiting" | "names", put: (id: string) => string, back: (id: string) => string) => { out.push(...gained(a[key], b[key]).map(put), ...gained(b[key], a[key]).map(back)); };
  list("joined", (id) => `Put together by hand: ${named(id)}`, (id) => `Undid a match made by hand: ${named(id)}`);
  list("apart", (id) => `Took apart: ${named(id)}`, (id) => (b.joined?.includes(id) ? "" : `Put back together: ${named(id)}`));
  const span = (id: string) => id.slice(5).split(" ").map(dayLong).join(" to ");
  list("agreed", (id) => id.startsWith("gap: ") ? `Said that nothing happened from ${span(id)}` : `Agreed that these belong together: ${named(id)}`, (id) => id.startsWith("gap: ") ? `No longer said that nothing happened from ${span(id)}` : `No longer agreed: ${named(id)}`);
  list("names", (id) => `Two names for one payee: ${id}`, (id) => `No longer one payee: ${id}`);
  if ((a.near ?? 5) !== (b.near ?? 5)) out.push(`Dates may now differ by ${plural(b.near ?? 5, "day")}`);
  if (sameEnd) {
    list("waiting", (id) => `Said to be real and not at the bank yet: ${named(id)}`, (id) => `No longer said to be on its way: ${named(id)}`);
    const typed = (key: keyof Pick<Settings, "bankClosing" | "booksClosing">, what: string) => { if (a[key] !== b[key]) out.push(b[key] === undefined ? `Took away the balance typed for ${what}` : `Typed ${amount(b[key])} as the balance ${what}`); };
    typed("bankClosing", "on the statement"); typed("booksClosing", "in the software");
  }
  if (was.ledgers === now.ledgers) out.push(...gained(was.fixed, now.fixed).map((id) => `Marked as fixed: ${named(id)}`), ...gained(now.fixed, was.fixed).map((id) => `No longer marked as fixed: ${named(id)}`));
  for (const id of new Set([...Object.keys(was.notes ?? {}), ...Object.keys(now.notes ?? {})])) { const n = now.notes?.[id]; if (was.notes?.[id] !== n) out.push(n ? `Note on ${named(id)}: ${n}` : `Removed the note on ${named(id)}`); }
  for (const [when, signs] of Object.entries(now.signs ?? {})) for (const as of ["prepared", "reviewed"] as const) { const s = signs[as]; if (s && s !== was.signs?.[when]?.[as]) { const [from, to] = when.split(" ") as [string, string]; out.push(`${s.by} ${as} ${dayLong(from)} to ${dayLong(to)}`); } }
  for (const [when, signs] of Object.entries(was.signs ?? {})) for (const as of ["prepared", "reviewed"] as const) if (signs[as] && !now.signs?.[when]?.[as]) out.push(`Took away the name of ${signs[as].by}`);
  return out.filter(Boolean);
}

/** What changed between two states of one client. Empty when nothing worth writing down did. */
export function describe(was: Job, now: Job): string[] {
  const out: string[] = [], many = now.accounts.length > 1 || was.accounts.length > 1;
  if (was.client !== now.client && now.client) out.push(`Named the client ${now.client}`);
  now.accounts.forEach((a, i) => {
    const old = was.accounts.find((x) => x.id === a.id);
    if (!old) out.push("Added an account"); else if (old !== a) out.push(...ofAccount(old, a).map((t) => (many ? `${nameOf(a, i)}: ${t}` : t)));
  });
  was.accounts.forEach((a, i) => { if (!now.accounts.some((x) => x.id === a.id)) out.push(`Removed the account ${nameOf(a, i)}`); });
  return out;
}

/** The new state with what was done written at the end of its history. */
export function logged(was: Job, now: Job, at: string): Job {
  const what = was === now ? [] : describe(was, now);
  return what.length ? { ...now, log: [...(now.log ?? []), ...what.map((w) => ({ at, what: w }))].slice(-MOST) } : now;
}
