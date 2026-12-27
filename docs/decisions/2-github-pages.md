# 2. A website of plain files on GitHub Pages

## The question

Where can a free tool live without costing anything to run?

## The choice

GitHub Pages. It is free for a public repository, the site is only a folder of files, and the workflow that runs the tests also puts it online.

## What follows

- Pages sends no headers of our own, so the content security policy is a `<meta>` tag. That covers everything used here. It cannot stop another site from showing the page in a frame.
- The site lives under `/spot-the-penny`, so a build needs `NEXT_PUBLIC_BASE`. `npm run build` sets it.
- Saved work belongs to the web address. A move to another address does not bring it along; a backup does.
