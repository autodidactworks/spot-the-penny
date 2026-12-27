# Spot the Penny

Your books say one number and your bank says another. Spot the Penny finds out why, down to the penny.

**[Open the tool](https://autodidactworks.github.io/spot-the-penny/)** · **[Try it with sample books](https://autodidactworks.github.io/spot-the-penny/check#sample)**

Free, no sign-up, and your files never leave your computer.

![The front page: two stacks of ledger lines with four lines out of place](docs/pictures/home.png)

## How it works

1. Add the bank statement.
2. Add the same account exported from QuickBooks, Xero or a spreadsheet.
3. Read the answer: every payment that is missing, entered twice, typed wrong or not at the bank yet, until the causes add up to the whole difference.

![The result: a difference of £412.60, explained by four causes](docs/pictures/result.png)

## What you get

- **Many file types.** Statements as PDF, CSV, Excel, OFX, QBO, QFX, QIF, MT940 or CAMT.053. Books as Excel or CSV. You can also paste rows.
- **Clear causes.** Each one says what happened and what to do about it. You can see why every line was matched, and change a match by hand.
- **All your clients on one page.** Each month shows as proven or still to fix.
- **A proof to hand over.** Save it as a PDF with your logo, as an Excel workbook, or as a CSV list of corrections.
- **Notes, sign-off by two people, a history and backups.**

![Three clients over five months, each month marked proven or to fix](docs/pictures/clients.png)

## Can you trust it?

A month is called **Proven** only when the statement adds up, every line has its partner or is still on its way to the bank, and nothing is left unexplained. If something is in doubt, the page says what.

- It finds all 120 mistakes planted in 24 invented months. They run with the tests.
- On larger sets of invented books, a few correct months in a thousand show a cause that is not there. With many card payouts around the end of a month it is about 8 checks in 100. [The full figures](docs/matching.md#how-well-it-does) are in the docs.
- **It has not been tried on a real statement yet.** Start with a month where you already know the answer.

## What it does not do

- Connect to a bank, QuickBooks or Xero. You export a file instead.
- Share work between people or devices. A backup file moves it.
- Read scans or photos, or currencies other than the pound.
- Use AI. The same files always give the same answer.

## Run it yourself

You need Node 22 or later, and Google Chrome for the browser test.

```sh
npm ci
npm run dev      # http://localhost:3000
npm run check    # lint, types, tests, build and a click through the tool in Chrome
```

To host your own copy, fork this repository, choose **GitHub Actions** under Settings, Pages, and push to `main`.

## How it is built

TypeScript, React and Next.js, exported as plain files. There is no server, database or tracking. The same code also builds [one HTML file](https://autodidactworks.github.io/spot-the-penny/spot-the-penny.html) that works offline.

- [Architecture](docs/architecture.md)
- [How the matching works](docs/matching.md)
- [Security](SECURITY.md)
- [Changes](CHANGELOG.md) and [how to contribute](CONTRIBUTING.md)

## Licence

[MIT](LICENSE). Spot the Penny compares two records. It is not an audit and not accounting advice.
