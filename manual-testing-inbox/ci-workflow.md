# CI workflow

Branch: `JFinchy/cleanup`
Files changed: `.github/workflows/ci.yml`

## What to verify

The first GitHub Actions workflow in the repo. Both jobs' exact commands pass locally,
but a runner's environment (fresh pnpm store, Linux, no cached Rust build) can only be
confirmed by the real run.

## Steps

1. Open the pull request for `JFinchy/cleanup` on GitHub, then its **Checks** tab.
2. Wait for **Build & lint (JS/TS apps)** and **Check web-leptos (Rust/WASM)**.
3. After merging, open the README on GitHub and look at the CI badge.

## Pass criteria

Both jobs green, and the README badge reads "passing".
