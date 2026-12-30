import { McpServer } from "@modelcontextprotocol/server";
import {
  RESOURCE_MIME_TYPE,
  registerAppResource,
  registerAppTool,
} from "@modelcontextprotocol/ext-apps/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { BACKENDS, getAdapter, type Backend, type Product } from "./adapters.js";
import { registerResources } from "./resources.js";
import {
  BasketError,
  addItem,
  applyPromo,
  clearBasket,
  createBasket,
  getBasket,
  removeItem,
  resetPromo,
  type Cart,
} from "./cart.js";

interface ToolResult {
  content: { type: "text"; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
  [key: string]: unknown;
}

function ok(summary: string, data?: Record<string, unknown>): ToolResult {
  return data
    ? { content: [{ type: "text", text: summary }], structuredContent: data }
    : { content: [{ type: "text", text: summary }] };
}

// Tool execution errors are returned as results, not thrown. The spec routes
// these back to the model so it can self-correct; thrown errors become
// protocol errors, which it cannot act on.
function fail(message: string): ToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}

const backendArg = z
  .enum(["rest", "trpc", "graphql"])
  .optional()
  .describe("Which backend protocol to fetch over. Defaults to rest.");

function resolveBackend(backend?: Backend): Backend {
  return backend ?? "rest";
}

function money(n: number): string {
  return `$${n.toFixed(2)}`;
}

function describeCart(cart: Cart): string {
  if (cart.items.length === 0) {
    return `Basket ${cart.id} is empty. Expires ${cart.expiresAt}.`;
  }
  const lines = cart.items.map(
    (i) => `  ${i.quantity}x ${i.product.name} @ ${money(i.product.price)} = ${money(i.product.price * i.quantity)}`,
  );
  const parts = [`Basket ${cart.id}:`, ...lines, `  Subtotal: ${money(cart.subtotal)}`];
  if (cart.discount > 0) {
    parts.push(`  Discount (${cart.promoCode}): -${money(cart.discount)}`);
  }
  parts.push(`  Total: ${money(cart.total)}`, `  Expires: ${cart.expiresAt}`);
  return parts.join("\n");
}

function describeProduct(p: Product): string {
  return `${p.name} — ${money(p.price)} (${p.stock} in stock)\n  id: ${p.id}\n  ${p.description}`;
}

const CART_UI_URI = "ui://techstore/cart.html";

// `src/` and `dist/` are siblings, so this resolves identically under tsx and
// after a tsup build.
const CART_UI_FILE = path.join(import.meta.dirname, "..", "dist-ui", "index.html");

async function readCartUi(): Promise<string> {
  try {
    return await readFile(CART_UI_FILE, "utf-8");
  } catch {
    return `<!doctype html><meta charset="utf-8"><body style="font:14px system-ui;padding:16px">
<b>Cart UI not built.</b><p>Run <code>npm run build:ui</code> in apps/mcp-techstore.</p></body>`;
  }
}

/** Wraps a basket mutation so an unknown/expired handle becomes a model-readable error. */
function withBasket(fn: () => Cart | Promise<Cart>): Promise<ToolResult> {
  return (async () => {
    try {
      const cart = await fn();
      return ok(describeCart(cart), cart as unknown as Record<string, unknown>);
    } catch (err) {
      if (err instanceof BasketError) return fail(err.message);
      return fail(err instanceof Error ? err.message : String(err));
    }
  })();
}

/**
 * Looked up as a URL path segment, so anything but an id must be refused: ""
 * asks REST for `/products/`, and the whole list comes back as one "product".
 */
const productId = z.string().uuid();

export function createServer(): McpServer {
  const server = new McpServer(
    {
      name: "techstore-mcp",
      title: "TechStore Playground",
      version: "0.1.0",
    },
    {
      instructions:
        "TechStore is a demo storefront exposed over MCP. The same product catalogue is " +
        "served by three interchangeable backends (REST, tRPC, GraphQL) — most tools take " +
        "an optional `backend` argument so you can compare them. Carts are stateful: call " +
        "create_basket first and pass the returned basket_id to every subsequent cart call.",
    },
  );

  server.registerTool(
    "list_backends",
    {
      title: "List backends",
      description:
        "List the three interchangeable backend protocols serving the TechStore catalogue, " +
        "with their endpoints and current reachability.",
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async () => {
      const rows = await Promise.all(
        BACKENDS.map(async (b) => {
          const adapter = getAdapter(b);
          return { backend: b, endpoint: adapter.endpoint, healthy: await adapter.health() };
        }),
      );
      const summary = rows
        .map((r) => `${r.healthy ? "up  " : "down"}  ${r.backend.padEnd(8)} ${r.endpoint}`)
        .join("\n");
      return ok(summary, { backends: rows });
    },
  );

  server.registerTool(
    "search_products",
    {
      title: "Search products",
      description:
        "Search the TechStore catalogue by name or description. Returns matching products " +
        "plus timing and payload-size stats for the backend used.",
      inputSchema: z.object({
        query: z.string().optional().describe("Case-insensitive substring match on name and description. Omit to list all."),
        backend: backendArg,
        limit: z.number().int().positive().max(50).optional().describe("Max results. Defaults to 10."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ query, backend, limit }) => {
      try {
        const { products, stats } = await getAdapter(resolveBackend(backend)).getProducts();
        const q = query?.toLowerCase();
        const matched = q
          ? products.filter(
              (p) => p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q),
            )
          : products;
        const capped = matched.slice(0, limit ?? 10);
        const header = `${matched.length} match${matched.length === 1 ? "" : "es"}${
          capped.length < matched.length ? ` (showing ${capped.length})` : ""
        } via ${stats.backend} in ${stats.ms}ms, ${stats.bytes} bytes`;
        const body = capped.map(describeProduct).join("\n\n");
        return ok(capped.length ? `${header}\n\n${body}` : header, {
          products: capped,
          matchCount: matched.length,
          stats,
        });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "get_product",
    {
      title: "Get product",
      description: "Fetch a single product by id.",
      inputSchema: z.object({
        product_id: productId.describe("The product's uuid, as returned by search_products."),
        backend: backendArg,
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ product_id, backend }) => {
      try {
        const { product, stats } = await getAdapter(resolveBackend(backend)).getProduct(product_id);
        if (!product) {
          return fail(`No product with id ${product_id}. Use search_products to find valid ids.`);
        }
        return ok(`${describeProduct(product)}\n\n(via ${stats.backend} in ${stats.ms}ms, ${stats.bytes} bytes)`, {
          product,
          stats,
        });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "compare_backends",
    {
      title: "Compare backends",
      description:
        "Fetch the full product catalogue over all three backends and compare latency, " +
        "payload size, and whether they agree on the data. This is the playground's core " +
        "demo: identical domain logic, three protocols.",
      outputSchema: z.object({
        results: z.array(
          z.object({
            backend: z.string(),
            endpoint: z.string(),
            ok: z.boolean(),
            ms: z.number().optional(),
            bytes: z.number().optional(),
            productCount: z.number().optional(),
            error: z.string().optional(),
          }),
        ),
        agree: z.boolean().describe("Whether every reachable backend returned the same product ids."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async () => {
      const results = await Promise.all(
        BACKENDS.map(async (backend) => {
          const adapter = getAdapter(backend);
          try {
            const { products, stats } = await adapter.getProducts();
            return {
              backend,
              endpoint: adapter.endpoint,
              ok: true,
              ms: stats.ms,
              bytes: stats.bytes,
              productCount: products.length,
              ids: products.map((p) => p.id).sort(),
            };
          } catch (err) {
            return {
              backend,
              endpoint: adapter.endpoint,
              ok: false,
              error: err instanceof Error ? err.message : String(err),
              ids: null as string[] | null,
            };
          }
        }),
      );

      const reachable = results.filter((r) => r.ok && r.ids);
      const agree =
        reachable.length > 1
          ? reachable.every((r) => JSON.stringify(r.ids) === JSON.stringify(reachable[0].ids))
          : true;

      const table = results
        .map((r) =>
          r.ok
            ? `${r.backend.padEnd(8)} ${String(r.ms).padStart(5)}ms ${String(r.bytes).padStart(7)}B  ${r.productCount} products`
            : `${r.backend.padEnd(8)} FAILED — ${r.error}`,
        )
        .join("\n");

      const verdict = reachable.length < 2
        ? "Not enough reachable backends to compare."
        : agree
          ? "All reachable backends returned identical product ids."
          : "WARNING: backends disagree on product ids.";

      // Strip the internal `ids` field — it exists only for the agreement check
      // and would bloat the model's context.
      const slim = results.map(({ ids, ...rest }) => rest);
      return ok(`${table}\n\n${verdict}`, { results: slim, agree });
    },
  );

  server.registerTool(
    "create_basket",
    {
      title: "Create basket",
      description:
        "Create a new shopping basket and return its handle. MCP has no session, so the " +
        "returned basket_id must be passed to every subsequent cart call. Baskets expire " +
        "30 minutes after creation.",
    },
    async () => {
      const cart = createBasket();
      return ok(
        `Created basket ${cart.id}. Pass this as basket_id on cart calls. Expires ${cart.expiresAt}.`,
        cart as unknown as Record<string, unknown>,
      );
    },
  );

  server.registerTool(
    "view_cart",
    {
      title: "View cart",
      description: "Show the contents and totals of a basket.",
      inputSchema: z.object({ basket_id: z.string().describe("Handle returned by create_basket.") }),
      annotations: { readOnlyHint: true },
    },
    async ({ basket_id }) => withBasket(() => getBasket(basket_id)),
  );

  server.registerTool(
    "add_to_cart",
    {
      title: "Add to cart",
      description: "Add a product to a basket, looking it up over the chosen backend.",
      inputSchema: z.object({
        basket_id: z.string().describe("Handle returned by create_basket."),
        product_id: productId.describe("The product's uuid."),
        quantity: z.number().int().positive().max(99).optional().describe("Defaults to 1."),
        backend: backendArg,
      }),
    },
    async ({ basket_id, product_id, quantity, backend }) => {
      try {
        getBasket(basket_id); // fail fast on a bad handle before hitting the network
        const { product } = await getAdapter(resolveBackend(backend)).getProduct(product_id);
        if (!product) {
          return fail(`No product with id ${product_id}. Use search_products to find valid ids.`);
        }
        return await withBasket(() => addItem(basket_id, product, quantity ?? 1));
      } catch (err) {
        if (err instanceof BasketError) return fail(err.message);
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "remove_from_cart",
    {
      title: "Remove from cart",
      description: "Remove a product from a basket entirely.",
      inputSchema: z.object({
        basket_id: z.string().describe("Handle returned by create_basket."),
        product_id: z.string().describe("The product's uuid."),
      }),
    },
    async ({ basket_id, product_id }) => withBasket(() => removeItem(basket_id, product_id)),
  );

  server.registerTool(
    "apply_promo",
    {
      title: "Apply promo code",
      description: "Apply a promo code to a basket. Valid codes: SAVE10 (10% off), MINUS20 ($20 off).",
      inputSchema: z.object({
        basket_id: z.string().describe("Handle returned by create_basket."),
        code: z.string().describe("The promo code, case-insensitive."),
      }),
    },
    async ({ basket_id, code }) => withBasket(() => applyPromo(basket_id, code)),
  );

  server.registerTool(
    "reset_promo",
    {
      title: "Remove promo code",
      description: "Remove any applied promo code from a basket.",
      inputSchema: z.object({ basket_id: z.string().describe("Handle returned by create_basket.") }),
    },
    async ({ basket_id }) => withBasket(() => resetPromo(basket_id)),
  );

  server.registerTool(
    "clear_cart",
    {
      title: "Clear cart",
      description: "Remove all items and any promo code from a basket, keeping the handle valid.",
      inputSchema: z.object({ basket_id: z.string().describe("Handle returned by create_basket.") }),
      annotations: { destructiveHint: true },
    },
    async ({ basket_id }) => withBasket(() => clearBasket(basket_id)),
  );

  // Phase 2 — the four API contracts as readable resources.
  registerResources(server);

  // Phase 3 — MCP App. The tool result is pushed into a sandboxed iframe, which
  // then calls back into these same tools. csp/permissions belong on the
  // resource's _meta.ui, not the tool's (the tool type declares them `never`).
  registerAppResource(
    server,
    "Cart panel",
    CART_UI_URI,
    {
      title: "TechStore cart panel",
      description: "Interactive cart UI rendered inside the conversation.",
      mimeType: RESOURCE_MIME_TYPE,
      _meta: {
        ui: {
          // Product images are seeded from picsum.photos.
          csp: { resourceDomains: ["https://picsum.photos", "https://*.picsum.photos"] },
          prefersBorder: true,
        },
      },
    },
    async () => ({
      contents: [{ uri: CART_UI_URI, mimeType: RESOURCE_MIME_TYPE, text: await readCartUi() }],
    }),
  );

  registerAppTool(
    server,
    "show_cart",
    {
      title: "Show cart panel",
      description:
        "Render an interactive cart panel in the conversation. The user can remove items " +
        "and apply promo codes directly in the panel; those actions call the same tools you " +
        "would. Prefer this over view_cart when the user wants to look at or adjust the cart.",
      inputSchema: z.object({ basket_id: z.string().describe("Handle returned by create_basket.") }),
      _meta: { ui: { resourceUri: CART_UI_URI } },
    },
    async ({ basket_id }) => withBasket(() => getBasket(basket_id)),
  );

  return server;
}
