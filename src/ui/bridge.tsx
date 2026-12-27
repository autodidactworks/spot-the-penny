import type { Cause } from "../core/reconcile";
import { amount, change, inWords } from "../core/words";

/** From the balance in the books to the balance at the bank, one cause at a time. The two balances are points and only the causes have a length, because the scale does not start at nought. */
export function Bridge({ books, causes, bank, onPick, picked }: { books: number; causes: Cause[]; bank: number; onPick?: (id: string) => void; picked?: string | undefined }) {
  const stops = [books];
  for (const c of causes) stops.push(stops.at(-1)! + c.effect);
  const low = Math.min(...stops, bank), high = Math.max(...stops, bank), span = high - low || 1, from = low - span * 0.04, whole = span * 1.08;
  const at = (n: number) => ((n - from) / whole) * 100;
  const point = (n: number, side: string) => <span className="track"><i className={side} style={{ left: `${at(n)}%` }} /></span>;
  const bar = (a: number, b: number) => <span className="track"><s style={{ left: `${at(Math.min(a, b))}%`, width: `${Math.max(0.8, at(Math.max(a, b)) - at(Math.min(a, b)))}%` }} /></span>;
  return (
    <ul className="bridge">
      <li className="end"><span>Balance in the books</span>{point(books, "books")}<span className="num">{amount(books)}</span></li>
      {causes.map((c, i) => {
        const w = inWords(c), inside = <><span>{w.who}<small>{w.title}</small></span>{bar(stops[i]!, stops[i + 1]!)}<span className="num">{change(c.effect)}</span></>;
        return <li key={c.id}>{onPick && c.bank.length + c.books.length > 0 ? <button type="button" aria-pressed={picked === c.id} onClick={() => onPick(c.id)}>{inside}</button> : inside}</li>;
      })}
      <li className="end"><span>Balance at the bank</span>{point(bank, "bank")}<span className="num">{amount(bank)}</span></li>
    </ul>
  );
}
