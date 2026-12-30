/**
 * End-to-end smoke test: drives the MCP server with a real MCP client over
 * Streamable HTTP, once as a 2025 client (initialize handshake) and once pinned
 * to protocol 2026-07-28, so neither era can break unnoticed. Requires the server and the four backends to be running:
 * `pnpm dev:mcp` from the repo root, and `pnpm --filter api-grpc dev`.
 *
 *   npx tsx scripts/smoke.ts
 */
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const URL_ = process.env.MCP_URL ?? "http://localhost:3005/mcp";

let passed = 0;
let failed = 0;

function check(label: string, cond: boolean, detail?: string): void {
  if (cond) {
    passed++;
    console.log(`  ok   ${label}`);
  } else {
    failed++;
    console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

// callTool's return type is a union — CallToolResult, or the legacy
// { toolResult } shape — so narrow on `content` before reading it.
type ToolCallResult = Awaited<ReturnType<Client["callTool"]>>;

function textOf(result: ToolCallResult): string {
  const blocks = ("content" in result ? result.content : []) as { type: string; text?: string }[];
  return (blocks ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("\n");
}

// resources/read returns text-or-blob contents; narrow before reading .text.
type ResourceEntry = Awaited<ReturnType<Client["readResource"]>>["contents"][number];

function bodyOf(entry: ResourceEntry | undefined): string {
  return entry && "text" in entry ? String(entry.text) : "";
}

const ERAS = [
  { era: "legacy", mode: "legacy" },
  { era: "modern", mode: { pin: "2026-07-28" } },
] as const;

async function suite({ era, mode }: (typeof ERAS)[number]): Promise<void> {
  console.log(`\n=== ${era} client ===`);
  await fetch(new URL("/trace", URL_), { method: "DELETE" });
  const client = new Client({ name: "smoke", version: "0.1.0" }, { versionNegotiation: { mode } });
  await client.connect(new StreamableHTTPClientTransport(new URL(URL_)));
  check(`negotiated the ${era} era`, client.getProtocolEra() === era, String(client.getProtocolEra()));

  console.log("\n# discovery");
  const { tools } = await client.listTools();
  check(`tools/list returned ${tools.length} tools`, tools.length === 12, `got ${tools.length}`);
  check("compare_backends declares an outputSchema", Boolean(tools.find((t) => t.name === "compare_backends")?.outputSchema));
  check("search_products is annotated read-only", tools.find((t) => t.name === "search_products")?.annotations?.readOnlyHint === true);

  console.log("\n# backends");
  const backends = await client.callTool({ name: "list_backends", arguments: {} });
  console.log(textOf(backends).split("\n").map((l) => `       ${l}`).join("\n"));
  const listed = (backends.structuredContent as { backends?: { backend: string; healthy: boolean }[] }).backends ?? [];
  check(
    "all four backends listed and reachable",
    listed.map((b) => b.backend).join() === "rest,trpc,graphql,grpc" && listed.every((b) => b.healthy),
    textOf(backends),
  );

  const compare = await client.callTool({ name: "compare_backends", arguments: {} });
  console.log(textOf(compare).split("\n").map((l) => `       ${l}`).join("\n"));
  const cmp = compare.structuredContent as { agree?: boolean; results?: { backend: string; ok: boolean; bytes?: number }[] } | undefined;
  check("compare_backends returned structuredContent", Boolean(cmp));
  check("backends agree on product ids", cmp?.agree === true);
  check(
    "compare_backends measured all four, gRPC included",
    cmp?.results?.length === 4 && cmp.results.every((r) => r.ok && (r.bytes ?? 0) > 0),
    textOf(compare),
  );

  console.log("\n# search across all four protocols");
  let firstId = "";
  for (const backend of ["rest", "trpc", "graphql", "grpc"] as const) {
    const r = await client.callTool({ name: "search_products", arguments: { query: "tech", backend, limit: 3 } });
    const sc = r.structuredContent as { products?: { id: string }[]; matchCount?: number } | undefined;
    check(`${backend} search returned matches`, (sc?.matchCount ?? 0) > 0, textOf(r).slice(0, 80));
    if (backend === "rest" && sc?.products?.length) firstId = sc.products[0].id;
  }

  for (const backend of ["graphql", "grpc"] as const) {
    const single = await client.callTool({ name: "get_product", arguments: { product_id: firstId, backend } });
    check(`get_product over ${backend} resolved`, !single.isError, textOf(single).slice(0, 80));
  }

  console.log("\n# cart lifecycle (handle-based state)");
  const created = await client.callTool({ name: "create_basket", arguments: {} });
  const basketId = (created.structuredContent as { id?: string } | undefined)?.id ?? "";
  check("create_basket returned an opaque handle", basketId.startsWith("bsk_"), basketId);

  const added = await client.callTool({ name: "add_to_cart", arguments: { basket_id: basketId, product_id: firstId, quantity: 2, backend: "grpc" } });
  check("add_to_cart succeeded", !added.isError, textOf(added).slice(0, 120));

  const promo = await client.callTool({ name: "apply_promo", arguments: { basket_id: basketId, code: "save10" } });
  const promoCart = promo.structuredContent as { discount?: number; subtotal?: number; total?: number } | undefined;
  check("SAVE10 applied case-insensitively", (promoCart?.discount ?? 0) > 0, textOf(promo).slice(0, 120));
  check(
    "total = subtotal - discount",
    Math.abs((promoCart?.total ?? 0) - ((promoCart?.subtotal ?? 0) - (promoCart?.discount ?? 0))) < 0.011,
    JSON.stringify(promoCart),
  );
  console.log(textOf(promo).split("\n").map((l) => `       ${l}`).join("\n"));

  const cleared = await client.callTool({ name: "clear_cart", arguments: { basket_id: basketId } });
  check("clear_cart emptied the basket", (cleared.structuredContent as { items?: unknown[] })?.items?.length === 0);

  console.log("\n# error paths (must be isError results, not protocol throws)");
  const badBasket = await client.callTool({ name: "view_cart", arguments: { basket_id: "bsk_does-not-exist" } });
  check("unknown basket -> isError", badBasket.isError === true);
  check("unknown basket message is actionable", /create_basket/.test(textOf(badBasket)), textOf(badBasket));

  const badProduct = await client.callTool({ name: "get_product", arguments: { product_id: "nope" } });
  check("unknown product -> isError", badProduct.isError === true);

  const badPromo = await client.callTool({ name: "apply_promo", arguments: { basket_id: basketId, code: "BOGUS" } });
  check("invalid promo -> isError", badPromo.isError === true);
  check("invalid promo lists valid codes", /SAVE10/.test(textOf(badPromo)), textOf(badPromo));

  console.log("\n# phase 2 — contracts as resources");
  const { resources } = await client.listResources();
  const uris = resources.map((r) => r.uri);
  for (const want of [
    "techstore://schema/prisma",
    "techstore://schema/graphql",
    "techstore://schema/trpc",
    "techstore://schema/openapi",
    "techstore://schema/proto",
  ]) {
    check(`${want} is listed`, uris.includes(want), uris.join(", "));
  }

  const sdl = await client.readResource({ uri: "techstore://schema/graphql" });
  const sdlText = bodyOf(sdl.contents[0]);
  check("GraphQL SDL came from live introspection", /type\s+Product/.test(sdlText), sdlText.slice(0, 120));

  const proto = await client.readResource({ uri: "techstore://schema/proto" });
  check("gRPC .proto readable", /service TechStoreService/.test(bodyOf(proto.contents[0])), bodyOf(proto.contents[0]).slice(0, 120));

  const openapi = await client.readResource({ uri: "techstore://schema/openapi" });
  const spec = JSON.parse(bodyOf(openapi.contents[0]) || "{}") as {
    openapi?: string;
    paths?: Record<string, unknown>;
  };
  check("OpenAPI document parses", typeof spec.openapi === "string", spec.openapi);
  check("OpenAPI documents /products/{id}", Boolean(spec.paths?.["/products/{id}"]), Object.keys(spec.paths ?? {}).join(", "));

  const prisma = await client.readResource({ uri: "techstore://schema/prisma" });
  check("Prisma schema readable", /model Product/.test(bodyOf(prisma.contents[0])));

  const { resourceTemplates } = await client.listResourceTemplates();
  check(
    "product resource template registered",
    resourceTemplates.some((t) => t.uriTemplate === "techstore://product/{id}"),
    resourceTemplates.map((t) => t.uriTemplate).join(", "),
  );
  const oneProduct = await client.readResource({ uri: `techstore://product/${firstId}` });
  check("product template resolves an instance", bodyOf(oneProduct.contents[0]).includes(firstId));

  console.log("\n# phase 3 — MCP App");
  const showCart = tools.find((t) => t.name === "show_cart");
  check("show_cart tool registered", Boolean(showCart));
  const uiMeta = showCart?._meta?.ui as { resourceUri?: string } | undefined;
  check("show_cart declares _meta.ui.resourceUri", uiMeta?.resourceUri === "ui://techstore/cart.html", JSON.stringify(showCart?._meta));
  check(
    "legacy ui/resourceUri key also written by the helper",
    showCart?._meta?.["ui/resourceUri"] === "ui://techstore/cart.html",
  );

  const panel = await client.readResource({ uri: "ui://techstore/cart.html" });
  const panelEntry = panel.contents[0];
  check("cart panel served with the MCP App mime type", panelEntry?.mimeType === "text/html;profile=mcp-app", String(panelEntry?.mimeType));
  const html = bodyOf(panelEntry);
  check("cart panel is real bundled HTML, not the not-built placeholder", html.includes("<!doctype html") && !html.includes("Cart UI not built"));
  check("cart panel JS is inlined for the CSP sandbox", !/<script[^>]+src=/.test(html), "found an external script src");

  const shown = await client.callTool({ name: "show_cart", arguments: { basket_id: basketId } });
  check("show_cart returns cart structuredContent for the iframe", Boolean(shown.structuredContent));

  await client.close();

  console.log("\n# protocol trace");
  const trace = (await (await fetch(new URL("/trace", URL_))).json()) as {
    frames: { direction: "in" | "out"; kind: string; method?: string }[];
  };
  const seen = (direction: "in" | "out", kind: string) =>
    trace.frames.some((f) => f.direction === direction && f.kind === kind);
  check("trace captured requests coming in", seen("in", "request"), `${trace.frames.length} frames`);
  check("trace captured responses going out", seen("out", "response"), `${trace.frames.length} frames`);
}

async function main(): Promise<void> {
  for (const era of ERAS) await suite(era);

  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error("\nsmoke test crashed:", err);
  process.exit(1);
});
