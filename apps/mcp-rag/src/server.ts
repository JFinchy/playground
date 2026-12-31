import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Rag } from "./rag.js";
import type { Passage } from "./search.js";

const passageSchema = z.object({
  sourceId: z.string().describe("Document section or product, e.g. README.md#quick-start."),
  uri: z.string().describe("Resource holding the whole document."),
  path: z.string(),
  headings: z.array(z.string()),
  startLine: z.number().int().optional(),
  endLine: z.number().int().optional(),
  score: z.number().describe("Comparable within one result list only."),
  text: z.string(),
});

function describe(p: Passage, rank: number): string {
  const lines = p.startLine ? ` (${p.path} lines ${p.startLine}-${p.endLine})` : "";
  return `[${rank}] ${p.sourceId}${lines}\n${p.headings.join(" > ")}\n\n${p.text}`;
}

export function createServer(rag: Rag): McpServer {
  const server = new McpServer(
    { name: "techstore-rag", title: "TechStore docs and catalogue search", version: "0.1.0" },
    {
      instructions:
        "Search over the TechStore Playground's documentation and product catalogue. Call " +
        "`search` with a question, answer from the passages and cite their sourceId. Read a " +
        "passage's uri for the whole document.",
    },
  );

  server.registerTool(
    "search",
    {
      title: "Search docs and catalogue",
      description:
        "Find passages in the repository's documentation and product catalogue that answer a " +
        "question. Returns the best passage from each of the top sources, best first. It " +
        "always returns something in semantic mode, so check that a passage really answers.",
      inputSchema: z.object({
        query: z.string().describe("A question or a few words."),
        limit: z.number().int().min(1).max(20).optional().describe("Sources to return. Defaults to 5."),
        kind: z.enum(["docs", "catalogue"]).optional().describe("Search only one kind. Omit for both."),
        mode: z
          .enum(["semantic", "keyword"])
          .optional()
          .describe(
            "semantic (default) matches meaning; keyword (BM25) matches exact terms, which suits " +
              "names, numbers and identifiers.",
          ),
      }),
      outputSchema: z.object({ mode: z.enum(["semantic", "keyword"]), passages: z.array(passageSchema) }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ query, limit = 5, kind, mode = "semantic" }) => {
      if (!query.trim()) {
        return { content: [{ type: "text", text: "query is empty. Pass a question or a few words." }], isError: true };
      }
      const passages = await rag.searcher.search(query, { mode, limit, kind });
      const nothing =
        kind === "catalogue" && rag.stats.products === 0
          ? "No product catalogue is loaded, so only documentation can be searched."
          : "No passage shares a term with the query. Try semantic mode.";
      return {
        content: [
          {
            type: "text",
            text: passages.length
              ? passages.map((p, i) => describe(p, i + 1)).join("\n\n---\n\n")
              : nothing,
          },
        ],
        structuredContent: { mode, passages: passages.map((p) => passageSchema.parse(p)) },
      };
    },
  );

  for (const doc of rag.documents) {
    server.registerResource(
      doc.id,
      doc.uri,
      { title: doc.title, mimeType: doc.mimeType },
      async (uri) => ({ contents: [{ uri: uri.href, mimeType: doc.mimeType, text: doc.text }] }),
    );
  }

  return server;
}
