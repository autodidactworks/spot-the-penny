# Architecture

A small website whose tool runs entirely in the browser. There is no server code, and nothing about the person or their files is ever sent. The website loads its PDF reader from its own address when the first PDF is added; the single file loads nothing.

    statement -> payments -> balance check -> repeats and gaps --\
                                                                  reconcile -> causes -> screen, proof, workbook
    ledger export -> table -> accounts and entries ---------------/

## Layers

Each layer may use only the ones below it. `tests/architecture.test.ts` checks this.

| Layer | Holds | May use |
| --- | --- | --- |
| `src/app` | The Next.js pages, their details, styles, and how the PDF worker is loaded | ui |
| `src/ui` | React components. They show state and call changes | browser, core |
| `src/browser` | Everything that needs a browser: saved work, reading files and saving files | core |
| `src/core` | Parsing, checks, matching, the proof, and every change to the data. Plain functions, no browser | fflate only |

`offline/` builds the same pages into one HTML file with Vite. What differs between the two is in one value, `Site` in `src/ui/site.tsx`.

## Inside core

| Job | Files |
| --- | --- |
| Read a PDF | `pdf`, `layout`, `parse`, `dates`, `money` |
| Read a CSV, or columns named by hand | `csv`, `columns` |
| Read OFX, QBO, QFX, QIF, MT940 and CAMT.053 | `formats` |
| Read an export of the books | `xlsx`, `ledger` |
| Prove the statement | `check` adds up every printed balance, `overlap` finds repeats, `bank` joins statements and finds gaps |
| Match | `reconcile`, `payee`, and `match` for account numbers. See [matching](matching.md) |
| Output | `words` puts causes in plain words, `proof` and `pdf-write` make the PDF, `report` and `xlsx-write` make the workbook and CSV files |
| The data | `types`, `job` (one client and every change to it), `practice` (all clients, and backups), `history`, `sample` |

## Rules that hold everywhere

- Money is whole pence. Money in is positive.
- Data is never changed in place. A change is a function from the old value to the new one, so it can be tested without a screen.
- A statement is `matched` only when the printed balances prove it. Anything else is `mismatch` or `unchecked`, with a reason in words.
- Saved work is one record in IndexedDB. Each change is stored on top of the newest record, so two tabs do not lose work. When the record cannot be read, nothing is written over it.

## What leaves the browser

Nothing. No file in `src` may use `fetch` or anything like it, and a test fails if one does. The content security policy refuses every address but the site's own files, and the single file may use no network at all. The browser test watches every request while it clicks through the whole tool.

## Tests

| What | Where |
| --- | --- |
| Statement reader: bank layouts, 3,000 random statements, past mistakes | `parse`, `layouts`, `random`, `traps-*` |
| Ledger reader and Excel | `ledger` |
| Matching: each rule, and 2,000 random months with planted mistakes | `reconcile` |
| 24 months with 120 planted mistakes | `planted` |
| Changes to the data, several clients and backups | `job`, `practice` |
| Other bank formats and columns named by hand | `formats` |
| Workbook, CSV files and search | `report` |
| The proof on paper, read back with the statement reader | `proof` |
| The layers above | `architecture` |
| The site, the single file and a sandboxed frame in Chrome | `scripts/browser-test.mjs` |

Known gaps: no real file has been tried, and only Chrome is tested.

## Choices

- [1. No server: statements stay in the browser](decisions/1-no-server.md)
- [2. A website of plain files on GitHub Pages](decisions/2-github-pages.md)
