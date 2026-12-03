<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Edge cases

Every change to a Labour Code rule (or any business rule) documents its edge cases:

- Add a section for the issue to `docs/edge-cases.md`: one row per case, saying what the app does, the article it rests on, and its status (Tested / To verify / Open / By design).
- Give each Tested case a unit test, and keep the table in step with the tests.
- Copy the list into an "Edge cases" section of the PR description.
- List open decisions for the product owner explicitly, rather than deciding them silently.
- When a review finds a new edge case, add its row in the same commit as the fix.
