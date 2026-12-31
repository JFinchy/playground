import { ProtocolError, ProtocolErrorCode, type McpServer, type Result } from "@modelcontextprotocol/server";

const LISTS = {
  "tools/list": "tools",
  "resources/list": "resources",
  "resources/templates/list": "resourceTemplates",
  "prompts/list": "prompts",
} as const;

function decode(cursor: unknown): number {
  // Checked first: `Buffer.from` would take `{"length": n}` as an array and allocate it.
  const match = typeof cursor === "string" ? /^offset:(\d+)$/.exec(Buffer.from(cursor, "base64url").toString()) : null;
  if (!match) throw new ProtocolError(ProtocolErrorCode.InvalidParams, "Invalid cursor");
  return Number(match[1]);
}

/** McpServer returns every list whole, so pages are cut by middleware around its handlers. */
export function paginate(server: McpServer, pageSize: number): void {
  for (const [method, key] of Object.entries(LISTS)) {
    server.server.use(method, async (request, ctx, next) => {
      const cursor = (request.params as { cursor?: unknown } | undefined)?.cursor;
      const start = cursor === undefined ? 0 : decode(cursor);
      const result = (await next(request, ctx)) as Result & Record<string, unknown>;
      const all = result[key] as unknown[];
      const end = start + pageSize;
      return {
        ...result,
        [key]: all.slice(start, end),
        ...(end < all.length && { nextCursor: Buffer.from(`offset:${end}`).toString("base64url") }),
      };
    });
  }
}
