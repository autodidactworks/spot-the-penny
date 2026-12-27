# Working on this

Node 22 or later and Google Chrome.

    npm ci
    npm run dev       # http://localhost:3000
    npm run check     # what GitHub runs, apart from its two npm audits

1. Branch from `main`, keep one subject per branch, open a pull request, and merge when the checks are green.
2. Write the failing test first when you fix a misread or a wrong cause. Use invented names and numbers.
3. Keep the layers in [docs/architecture.md](docs/architecture.md). A test fails if they are crossed.
4. Add a line to [CHANGELOG.md](CHANGELOG.md) for anything a user would notice.
5. Write down a choice that would be hard to undo in `docs/decisions`.

The one rule that matters most: never call a result "Proven" unless every balance and every match is. When in doubt, add a reason to `doubts`.
