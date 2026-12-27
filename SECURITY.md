# Security

This tool reads bank statements, so a leak is the worst thing that can happen to it.

## What protects a statement

- Files are read in the browser. There is no server code, account or database.
- The browser refuses to send data anywhere but to this site, and the single file may send nothing at all. The code has no `fetch` or anything like it, and `tests/architecture.test.ts` fails if one is added. `npm run test:browser` watches every request.
- The password of a locked PDF is used once to open it. It is not saved.
- Text from a statement is always drawn as text by React. `react/no-danger` keeps it that way.
- pdf.js runs with evaluation switched off: in a worker on the website, and in the page itself in the offline copy, whose policy allows no workers.
- An Excel file is read as text. Formulas and macros in it are never run, and a part that unpacks to more than 60 MB is refused.
- The account number at the top of a statement is not kept, only its last four digits and a check number from 0 to 96. About a hundred account numbers fit any such pair. File names and payees are kept as they are, so a number in those stays.
- A backup is checked in full before it replaces anything.

## What does not protect it

- No browser rule stops a page from moving to another address, or from asking its own site for an image, with data in the address. The code never does either. The browser test fails on any request to the site that is not one of its own files.
- WebRTC is not covered by the rule that blocks sending. The code never uses it.
- Saved work and backups are not encrypted. Anyone who can use the browser profile or open the backup file can read them.
- A browser extension with access to the page can read it.
- GitHub Pages sends no headers of our own, so the content security policy is in the page. It cannot stop another site from showing the tool in a frame.
- `script-src` allows inline scripts, because Next.js needs them on a page built ahead of time.

## Never put in this repository

Real statements, names or account numbers, in any form, tests and issues included. `/private` is ignored by git for trying real files on your own computer. If one is committed, removing it needs a history rewrite, not a new commit.

## Reporting a problem

Use **Report a vulnerability** on the Security tab of this repository, so that only its owner sees it. Do not send a real statement.
