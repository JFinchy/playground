# CI and root wiring for the new packages

Branch: `JFinchy/swarm-wiring`
Files changed: see `git log` on the branch. `PRIORITIES.md` has no line for this yet (the
worker was told not to edit it); suggested tier: **Critical**.

## What to verify

The workflow gained Node, Chromium and Rust/Elixir test jobs. Their commands passed on a Mac,
but nothing was pushed, so no job has run on GitHub or Linux.

## Steps

1. Open a pull request with these commits.
2. Watch the jobs `Tests (Node)`, `Tests (Chromium)`, `Renderer tests (Rust, Elixir)` and
   `Visual parity (every app)`.
3. In the Rust job's log, search for `SKIPPED`.

## Pass criteria

All four jobs pass within their time limits, and the Rust job's log has no `SKIPPED`.
