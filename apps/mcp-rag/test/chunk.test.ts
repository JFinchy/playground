import assert from "node:assert/strict";
import { test } from "node:test";
import { chunkMarkdown, indexText } from "../src/chunk.js";

test("one chunk per section, with its heading trail, GitHub anchor and line range", () => {
  const md = "# Title\n\nIntro.\n\n## Apps & ports\n\nBody.\n\n### `pnpm bench:prod`\n\nMore.\n";
  const chunks = chunkMarkdown("README.md", md);
  assert.deepEqual(
    chunks.map((c) => [c.sourceId, c.headings, c.startLine, c.endLine]),
    [
      ["README.md#title", ["Title"], 3, 3],
      ["README.md#apps--ports", ["Title", "Apps & ports"], 7, 7],
      ["README.md#pnpm-benchprod", ["Title", "Apps & ports", "pnpm bench:prod"], 11, 11],
    ],
  );
});

test("repeated headings get GitHub's numbered anchors", () => {
  const chunks = chunkMarkdown("d.md", "## Goal\n\na\n\n## Goal\n\nb\n");
  assert.deepEqual(chunks.map((c) => c.sourceId), ["d.md#goal", "d.md#goal-1"]);
});

test("a # inside a code fence is not a heading", () => {
  const chunks = chunkMarkdown("d.md", "## Run\n\n```sh\n# a comment\n\npnpm dev\n```\n");
  assert.equal(chunks.length, 1);
  assert.match(chunks[0].text, /# a comment[\s\S]*pnpm dev/);
});

test("long sections split on block boundaries and keep their source id", () => {
  const paragraph = (n: number) => `Paragraph ${n} ${"word ".repeat(30)}`.trim();
  const md = `## Long\n\n${[1, 2, 3, 4].map(paragraph).join("\n\n")}\n`;
  const chunks = chunkMarkdown("d.md", md, { maxChars: 350 });
  assert.equal(chunks.length, 2);
  assert.ok(chunks.every((c) => c.sourceId === "d.md#long" && c.text.length <= 350));
  assert.ok(chunks[1].text.startsWith("Paragraph 3"));
});

test("a long table is split by rows and every part repeats the header", () => {
  const rows = Array.from({ length: 20 }, (_, i) => `| row ${i} | value ${i} |`);
  const md = `## T\n\n| name | value |\n| --- | --- |\n${rows.join("\n")}\n`;
  const chunks = chunkMarkdown("d.md", md, { maxChars: 200 });
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((c) => c.text.startsWith("| name | value |\n| --- | --- |\n")));
  assert.ok(chunks.every((c) => c.text.length <= 200));
  assert.equal(chunks.flatMap((c) => c.text.match(/row \d+/g) ?? []).length, 20);
});

test("a single line longer than the limit is split on words", () => {
  const chunks = chunkMarkdown("d.md", `## L\n\n${"word ".repeat(200)}\n`, { maxChars: 120 });
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((c) => c.text.length <= 120));
});

test("indexed text carries the path and headings, without link targets or HTML", () => {
  const [chunk] = chunkMarkdown(
    "apps/x/README.md",
    '## Run\n\n<img src="a.png" alt="a chart"> See [the roadmap](docs/ROADMAP.md) ![a shot](b.png)\n',
  );
  const text = indexText(chunk);
  assert.match(text, /apps\/x\/README\.md/);
  assert.match(text, /Run/);
  assert.match(text, /a chart See the roadmap a shot/);
  assert.doesNotMatch(text, /a\.png|b\.png|ROADMAP\.md\)/);
});
