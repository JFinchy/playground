export type SourceKind = "docs" | "catalogue";

export interface Chunk {
  /** What an answer can cite: a document section or a product. Long sections share one. */
  sourceId: string;
  /** MCP resource holding the whole document. */
  uri: string;
  path: string;
  kind: SourceKind;
  headings: string[];
  text: string;
  startLine?: number;
  endLine?: number;
}

/**
 * About 250-350 tokens of prose. The embedding model reads at most 512, and the test that
 * checks every real chunk against that limit is test/model/chunk-size.test.ts.
 */
const MAX_CHARS = 1000;

interface Block {
  text: string;
  startLine: number;
  endLine: number;
}

interface Section {
  anchor: string;
  headings: string[];
  blocks: Block[];
}

interface Line {
  text: string;
  no: number;
}

/** The anchor GitHub gives a heading, so a cited source is a working link. */
export function slugify(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

function plainHeading(raw: string): string {
  return raw.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/`/g, "");
}

function toBlock(lines: Line[]): Block {
  return { text: lines.map((l) => l.text).join("\n"), startLine: lines[0].no, endLine: lines[lines.length - 1].no };
}

/** Splits into sections at headings and blocks at blank lines, leaving code fences whole. */
function parseSections(markdown: string): Section[] {
  const sections: Section[] = [{ anchor: "", headings: [], blocks: [] }];
  const stack: { level: number; title: string }[] = [];
  const seen = new Map<string, number>();
  let pending: Line[] = [];
  let fence: string | null = null;

  const flush = (): void => {
    if (pending.length) sections[sections.length - 1].blocks.push(toBlock(pending));
    pending = [];
  };

  markdown.split(/\r?\n/).forEach((text, i) => {
    const marker = /^\s*(`{3,}|~{3,})/.exec(text)?.[1];
    if (fence) {
      pending.push({ text, no: i + 1 });
      if (marker?.startsWith(fence) && text.trim() === marker) fence = null;
      return;
    }
    if (marker) {
      fence = marker;
      pending.push({ text, no: i + 1 });
      return;
    }

    const heading = /^(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/.exec(text);
    if (heading) {
      flush();
      const level = heading[1].length;
      const title = plainHeading(heading[2]);
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
      stack.push({ level, title });

      const slug = slugify(title);
      const repeat = seen.get(slug) ?? 0;
      seen.set(slug, repeat + 1);
      sections.push({
        anchor: repeat ? `${slug}-${repeat}` : slug,
        headings: stack.map((h) => h.title),
        blocks: [],
      });
    } else if (text.trim() === "" || /^-{3,}$/.test(text.trim())) {
      flush();
    } else {
      pending.push({ text, no: i + 1 });
    }
  });
  flush();

  return sections;
}

function splitLongLine(line: Line, max: number): Line[] {
  const parts: Line[] = [];
  let rest = line.text;
  while (rest.length > max) {
    const space = rest.lastIndexOf(" ", max);
    const cut = space > 0 ? space : max;
    parts.push({ text: rest.slice(0, cut), no: line.no });
    rest = rest.slice(cut).trimStart();
  }
  if (rest) parts.push({ text: rest, no: line.no });
  return parts;
}

/** Breaks one oversized block by lines. A table keeps its header on every part. */
function splitBlock(block: Block, max: number): Block[] {
  if (block.text.length <= max) return [block];

  let lines: Line[] = block.text.split("\n").map((text, i) => ({ text, no: block.startLine + i }));
  const isTable = lines.length > 2 && lines[0].text.startsWith("|") && /^\|?\s*:?-{3}/.test(lines[1].text);
  let header = isTable ? `${lines[0].text}\n${lines[1].text}\n` : "";
  if (header.length > max / 2) header = "";
  if (header) lines = lines.slice(2);
  const room = max - header.length;

  const parts: Block[] = [];
  let current: Line[] = [];
  const emit = (): void => {
    if (!current.length) return;
    const part = toBlock(current);
    parts.push({ ...part, text: header + part.text });
    current = [];
  };

  for (const line of lines.flatMap((l) => splitLongLine(l, room))) {
    if (current.length && [...current, line].map((l) => l.text).join("\n").length > room) emit();
    current.push(line);
  }
  emit();

  return parts;
}

function pack(blocks: Block[], max: number): Block[] {
  const packed: Block[] = [];
  for (const block of blocks.flatMap((b) => splitBlock(b, max))) {
    const last = packed[packed.length - 1];
    if (last && last.text.length + 2 + block.text.length <= max) {
      last.text += `\n\n${block.text}`;
      last.endLine = block.endLine;
    } else {
      packed.push({ ...block });
    }
  }
  return packed;
}

export function chunkMarkdown(path: string, markdown: string, { maxChars = MAX_CHARS } = {}): Chunk[] {
  return parseSections(markdown).flatMap((section) =>
    pack(section.blocks, maxChars).map(
      (block): Chunk => ({
        sourceId: section.anchor ? `${path}#${section.anchor}` : path,
        uri: `rag://docs/${path}`,
        path,
        kind: "docs",
        headings: section.headings,
        text: block.text,
        startLine: block.startLine,
        endLine: block.endLine,
      }),
    ),
  );
}

/**
 * What both search methods index: where the passage is, then its words without the
 * markup. Link targets and HTML attributes are noise to a model and to term counts.
 */
export function indexText(chunk: Chunk): string {
  const body = chunk.text
    .replace(/<img\b[^>]*?\balt="([^"]*)"[^>]*>/g, "$1")
    .replace(/<\/?(?:img|p|div|table|tr|td|th|sub|sup|kbd|br|a|b|details|summary)\b[^<>]*>/g, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
  return `${[chunk.path, ...chunk.headings].join(" > ")}\n${body}`;
}
