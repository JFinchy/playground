#!/usr/bin/env bash
# Rebuilds the vendored @gate tarballs from a fresh clone in a temporary directory.
# It never builds in, or writes to, an existing checkout of gate.
#
#   vendor/gate/rebuild.sh [commit]        GATE_SOURCE=<url or path> to clone from elsewhere
set -euo pipefail

COMMIT="${1:-dd6f49bff47aa1aa72408b8f90e3ca8293bb6548}"
SOURCE="${GATE_SOURCE:-https://github.com/JFinchy/gate.git}"
# Only pure TypeScript packages. @gate/pii ships a per-platform .node binary (see README.md).
PACKAGES=(core mcp)

here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

git clone --quiet "$SOURCE" "$work/gate"
git -C "$work/gate" checkout --quiet --detach "$COMMIT"
cd "$work/gate"
pnpm install --frozen-lockfile
pnpm --filter '@gate/mcp...' build
for package in "${PACKAGES[@]}"; do
  (cd "packages/$package" && pnpm pack --pack-destination "$work/out" >/dev/null)
done

rm -f "$here"/*.tgz
cp "$work"/out/*.tgz "$here/"
(cd "$here" && shasum -a 256 *.tgz)
echo "Built from $(git -C "$work/gate" rev-parse HEAD). Run 'pnpm install' to refresh the lockfile, and record the commit in README.md."
