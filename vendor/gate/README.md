# Vendored `@gate` tarballs

[gate](https://github.com/JFinchy/gate) is not on npm (`@gate/*` returns 404), so the
packages this repo needs are built from source and committed here.

| | |
| --- | --- |
| Source | `https://github.com/JFinchy/gate.git` |
| Commit | `dd6f49bff47aa1aa72408b8f90e3ca8293bb6548` (`main`, 2026-12-29) |
| Licence | MIT per gate's README. The repository has **no `LICENSE` file** at that commit |

| Tarball | SHA-256 | Used by |
| --- | --- | --- |
| `gate-core-0.1.0.tgz` | `0ba150f913aeb109155e565e0a64f2c068f83b0e508b5695e792082d85692eb0` | `@gate/mcp` |
| `gate-mcp-0.1.0.tgz` | `797c15d0c9aac4bcd3c5dd0837af82c4efa2154990df6aef5aae1394d0b6545f` | `apps/gate-checks`, `apps/mcp-gateway` |

## Rebuild

```sh
vendor/gate/rebuild.sh            # the commit above
vendor/gate/rebuild.sh <commit>   # another one
pnpm install                      # refresh the lockfile's integrity hashes
```

The script clones into a temporary directory and builds there. At the commit above a
rebuild is byte-identical, so `git status` stays clean. `GATE_SOURCE=<path or url>`
clones from somewhere else.

The packages depend on each other by version number (`@gate/mcp` wants
`@gate/core@0.1.0`), so `pnpm-workspace.yaml` overrides both names to these files.
Without the override pnpm would ask the public registry. **Never
`pnpm add @gate/...` from the registry**: the names are not ours there.

## Why `@gate/pii` is not here

Its tarball carries one native binary, built for the machine that packed it. Packed on
this Mac that is `gate-pii.darwin-arm64.node` (Mach-O arm64) and nothing else.

- `pnpm install --frozen-lockfile` would still succeed on Linux CI: nothing compiles or
  checks the platform at install time.
- The first redaction would then fail. The loader finds no `linux-x64` binary, falls
  back to "the only `.node` here", cannot load a Mach-O file and throws
  `GATE_PII_FAIL_CLOSED`. (Read from `ts/native.ts`; not run on Linux.)

So the gateway redacts with `DefaultRegexPiiScanner` from `@gate/mcp`, which is plain
TypeScript. To use `@gate/pii` later, fix it in gate: build `linux-x64-gnu` next to the
macOS targets (`napi build --target x86_64-unknown-linux-gnu --zig`, or a CI matrix),
and pack only once every `.node` file is in place. It would still not fit the gateway as
it is: `createZodPiiFence` redacts fields named in a Zod schema, and the gateway does
not know the schema of an upstream's result.
