"use client";

import { useState } from "react";

const COUNT = 15, OUT: Record<Side, number[]> = { bank: [4, 11], books: [7, 13] };
type Side = "bank" | "books";

/** Two stacks of ledger lines. The lines that are out of place have slid out, until the gap is closed. */
export function Stacks() {
  const [closed, setClosed] = useState(false);
  const plate = (side: Side, i: number) => {
    const out = OUT[side].includes(i), away = out && !closed, sign = side === "bank" ? 1 : -1;
    const move = `translate3d(${closed ? sign * 20 : 0}px, ${away ? (side === "bank" ? 150 : -140) : 0}px, ${i * 17}px)`;
    return <i key={side + i} className={`${side} ${i === COUNT - 1 ? "top" : ""} ${away ? "away" : ""}`} style={{ transform: move }} />;
  };
  return (
    <div>
      <div id="stage" aria-hidden="true"><div id="pair" className={closed ? "closed" : ""}>{(["bank", "books"] as const).flatMap((s) => Array.from({ length: COUNT }, (_, i) => plate(s, i)))}</div></div>
      <div id="caption"><span><b className="bank">Bank</b></span><span><b className="books">Books</b></span><span>{closed ? "Every line has its partner" : "Four lines are out of place"}</span><button className="quiet" type="button" onClick={() => setClosed(!closed)}>{closed ? "Open it again" : "Close the gap"}</button></div>
    </div>
  );
}
