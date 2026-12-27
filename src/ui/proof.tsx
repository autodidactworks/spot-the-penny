import { useMemo, useState } from "react";
import { readLogo } from "../browser/reader";
import { saveFile } from "../browser/save-file";
import { today } from "../browser/store";
import { MOST } from "../core/history";
import { corrections, sign, signsOf } from "../core/job";
import { writePdf } from "../core/pdf-write";
import { proofOf } from "../core/proof";
import { correctionsCsv, missingCsv, missingOf, workbookOf } from "../core/report";
import { dayLong, plural } from "../core/words";
import { Field, FilePicker } from "./controls";
import { fileName } from "./keep";
import type { Props } from "./result";

const PDF = "application/pdf", XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", CSV = "text/csv";

/** The page for the month-end file, with who prepared it, and the same check as files for other programs. */
export function ProofView({ client, log, checked: { account, name }, result: r, change, logo, onLogo }: Props) {
  const proof = useMemo(() => proofOf({ client, name, account, result: r, today: today(), logo }), [client, name, account, r, logo]);
  const [note, setNote] = useState<{ text: string; bad?: boolean; about: unknown } | null>(null), said = note?.about === proof ? note : null;
  const signs = signsOf(account, r, proof.print), real = r.causes.filter((c) => c.kind !== "late").length, missing = missingOf(r).length;
  const say = (text: string, bad = false) => setNote({ text, bad, about: proof });
  const save = async (what: string, ending: string, type: string, make: () => Uint8Array | string) => {
    const file = `${fileName(client, name, r.to, what)}.${ending}`;
    try { await saveFile(file, make(), type); say(`Saved as ${file}`); } catch (err) { say(`The file was not saved. ${(err as Error).message}`, true); }
  };
  const pick = async ([f]: File[]) => { try { onLogo(await readLogo(f!)); } catch (err) { say((err as Error).message, true); } };
  const signer = (as: "prepared" | "reviewed", label: string) => {
    const s = signs.find((x) => x.as === as);
    return (
      <div><Field label={label} value={s && !s.old ? s.by : ""} maxLength={60} onSave={(t) => { change((a) => sign(a, r, as, t, today(), proof.print)); return t.trim(); }} />
        {s && <p role="status" className={s.old ? "fail" : "soft"}>{s.old ? `${s.by} signed on ${dayLong(s.on)}, and something changed since. Type the name again to sign what is here now.` : `Signed on ${dayLong(s.on)}`}</p>}</div>
    );
  };
  const both = signs.length === 2 && signs.every((s) => !s.old) && signs[0]!.by.toLowerCase() === signs[1]!.by.toLowerCase();
  return (
    <>
      <section id="proof">
        <div className="prooftop"><h2>{r.proven ? "The proof" : "The proof so far"}</h2>
          <button className={r.proven ? "main" : "quiet"} type="button" onClick={() => void save(r.proven ? "proof" : "check", "pdf", PDF, () => writePdf(proof))}>Save as PDF</button>
          <button className="quiet" type="button" onClick={() => void save("check", "xlsx", XLSX, () => workbookOf({ proof, result: r, account, log }))}>Save as Excel</button>
          {real > 0 && <button className="plain" type="button" onClick={() => void save("corrections", "csv", CSV, () => correctionsCsv(r, account))}>List of {plural(real, "correction")} (CSV)</button>}
          {missing > 0 && <button className="plain" type="button" onClick={() => void save("missing lines", "csv", CSV, () => missingCsv(r))}>Only the {plural(missing, "missing line")} (CSV)</button>}
        </div>
        <p className={said?.bad ? "fail" : "soft"} role="status">{said?.text}</p>
        <div className="signs">{signer("prepared", "Prepared by")}{signer("reviewed", "Reviewed by")}
          <div className="bar"><FilePicker id="logo" className="plain" accept="image/png,image/jpeg,image/webp" onFiles={(f) => void pick(f)}>{logo ? "Change your logo" : "Put your logo on it"}</FilePicker>{logo && <button className="plain" type="button" onClick={() => onLogo(null)}>Remove the logo</button>}</div>
        </div>
        {both && <p className="soft">The same person prepared and reviewed this. A second pair of eyes catches more.</p>}
        <article id="paper">
          {/* A picture out of the file itself, so there is nothing to optimise. */}
          {/* oxlint-disable-next-line next/no-img-element */}
          {logo && <img src={`data:image/jpeg;base64,${logo.data}`} alt="Your logo" width={logo.width} height={logo.height} />}
          <p>{proof.over}</p><h3>{proof.title}</h3>
          <table><tbody>{proof.lines.map((l, i) => <tr key={i} className={l.bold ? "bold" : ""}><td>{l.text}</td><td>{l.figure}</td></tr>)}</tbody></table>
          {proof.notes.map((n) => <p key={n}>{n}</p>)}{proof.signs.map((n) => <p key={n}><b>{n}</b></p>)}<p className="small">{proof.small}</p>
        </article>
        {corrections(account, r) === "other" && <p className="soft">The new export changed more than the causes that were listed, so the corrections are not itemised.</p>}
      </section>
      {!!log?.length && <details id="history"><summary>What was done for this client, {plural(log.length, "step")}</summary>
        <p className="soft">Kept in this browser and in the Excel file. {log.length >= MOST && `Only the last ${MOST} steps are kept. `}It is a memory aid and can be changed by whoever has the computer.</p>
        <ol>{[...log].reverse().map((e, i) => <li key={i}><time dateTime={e.at}>{new Date(e.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</time><span>{e.what}</span></li>)}</ol>
      </details>}
    </>
  );
}
