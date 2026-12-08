# Manual testing inbox

Where implementation-complete work (it compiles, lint and CI pass) waits for a human
to actually click through it. "The build is green" is not the same guarantee as
"someone confirmed this works", especially for timing, visual and browser-specific behaviour.

## How it works

- A branch that's done but not manually exercised adds one file here,
  `<feature-slug>.md`, named for the feature, not the branch. It states at the top
  which branch it came from, so a fix can be routed back there.
- The same change adds one line to [`PRIORITIES.md`](PRIORITIES.md), in the tier that
  matches its impact *if it turned out to be broken*.
- Work `PRIORITIES.md` top-down, Critical first, against the merged `main` build.
- **Pass:** move the line to **Backlog (passed)** with the date. Keep the detail file
  as the record of what was verified and how.
- **Fail:** leave the line in its tier, add a one-line note saying what broke, fix it
  on the originating branch, re-merge, re-test.

Critical, Important and Minor all empty means everything merged so far has been
verified. The permanent record of what a feature *does* lives in the README and
`docs/ROADMAP.md`; files here record the *verification*.

## Tiers

- **Critical:** blocks the project moving forward (data layer, CI, security).
- **Important:** a core feature or flow. Verify soon; nothing is blocked on it.
- **Minor:** cosmetic, an edge case or polish.
- **Backlog (passed):** dated log, newest first.

## Detail file format

```markdown
# <Feature name>

Branch: `<branch>`
Files changed: <short list>

## What to verify
## Steps
## Pass criteria
```
