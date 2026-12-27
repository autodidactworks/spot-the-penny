# 1. No server: statements stay in the browser

## The question

The tool reads bank statements. Where should that happen?

## The choice

- **Everything runs in the browser.** There is no server code, account or database, and the page may not send data anywhere. Nobody has to trust a promise about uploads: the browser refuses them.
- **Next.js builds the pages ahead of time.** The front page has real text in it for search engines and for people without JavaScript.
- **Vite builds the same components into one HTML file.** It works with the internet switched off, which is the easiest way to try a real statement without worry.

## What else was considered

| Option | Why not |
| --- | --- |
| Read statements on a server | Breaks the promise, and costs money every month |
| Vite alone | Less code, but the public pages would be empty until the script runs |
| An AI that explains the differences | The same files have to give the same answer every time, and statements would leave the computer |

## What follows

- Live links to QuickBooks, Xero or a bank are not possible, because they need a server with secret keys. People export a file instead.
- Work is kept in one browser. A backup file moves it to another.
