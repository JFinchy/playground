/** What each server offers, and that ordinary calls answer within bounds. */
import type { JsonSchemaSubset, McpHarness } from "@gate/mcp";
import "@gate/mcp/vitest";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { PRODUCTS } from "../src/catalogue.js";
import { BUDGET_TOKENS, PORTS, url } from "../src/config.js";
import { allTools, openHarness } from "../src/harness.js";
import { UPSTREAMS } from "../src/stack.js";

const string = { type: "string" };
const takes = (required: Record<string, { type: string }> = {}, optional: Record<string, { type: string }> = {}): JsonSchemaSubset => ({
  required: Object.keys(required),
  properties: { ...required, ...optional },
});
const basket = { basket_id: string };
const item = { basket_id: string, product_id: string };

const CONTRACT: Record<string, Record<string, JsonSchemaSubset>> = {
  core: {
    echo: takes({ text: string }),
    add: takes({ a: { type: "number" }, b: { type: "number" } }),
    fail: takes(),
    mixed_content: takes(),
    region_echo: takes({ region: string }),
    echo_client: takes(),
    echo_trace: takes(),
    update_note: takes({ id: string, text: string }),
    toggle_extras: takes(),
  },
  interactive: {
    book_table: takes(),
    authorize: takes(),
    wizard: takes(),
    count: takes({ to: { type: "integer" } }),
    long_job: takes({ job: string }),
    job_status: takes({ job: string }),
  },
  tasks: {
    slow_report: takes({}, { delayMs: { type: "integer" } }),
    required_report: takes({}, { delayMs: { type: "integer" } }),
    approval_task: takes(),
    doomed_task: takes(),
  },
  apps: { show_counter: takes(), increment_counter: takes(), ui_support: takes() },
  legacy: { list_client_roots: takes(), roots_change_count: takes(), ask_model: takes({ prompt: string }), make_noise: takes() },
  rag: { search: takes({ query: string }, { limit: { type: "integer" }, kind: string, mode: string }) },
  techstore: {
    list_backends: takes(),
    search_products: takes({}, { query: string, backend: string, limit: { type: "integer" } }),
    get_product: takes({ product_id: string }, { backend: string }),
    compare_backends: takes(),
    create_basket: takes(),
    view_cart: takes(basket),
    add_to_cart: takes(item, { quantity: { type: "integer" }, backend: string }),
    remove_from_cart: takes(item),
    apply_promo: takes({ basket_id: string, code: string }),
    reset_promo: takes(basket),
    clear_cart: takes(basket),
    show_cart: takes(basket),
  },
};

const urlOf = (server: string) => UPSTREAMS.find((upstream) => upstream.name === server)!.url;

const harnesses = new Map<string, McpHarness>();
beforeAll(async () => {
  for (const { name, url: direct } of UPSTREAMS) harnesses.set(name, await openHarness(direct, "2025"));
  harnesses.set("gateway", await openHarness(url(PORTS.gateway), "2026"));
});
afterAll(async () => {
  for (const harness of harnesses.values()) await harness.close();
});

describe.each(Object.entries(CONTRACT))("%s", (server, tools) => {
  test("offers exactly these tools", async () => {
    const offered = await harnesses.get(server)!.listTools();
    expect(offered.map((tool) => tool.name).sort()).toEqual(Object.keys(tools).sort());
    for (const [name, schema] of Object.entries(tools)) {
      await expect(harnesses.get(server)).toExposeTool(name);
      await expect(harnesses.get(server)).toMatchToolSchema(name, schema);
      // gate's matcher lets extra arguments through, so the names are compared too.
      const actual = offered.find((tool) => tool.name === name)!.inputSchema as JsonSchemaSubset;
      expect([...(actual.required ?? [])].sort(), `${name} required`).toEqual([...schema.required!].sort());
      expect(Object.keys(actual.properties ?? {}).sort(), `${name} arguments`).toEqual(Object.keys(schema.properties!).sort());
    }
  });

  test("offers the same through the gateway's passthrough", async () => {
    const direct = await allTools(urlOf(server), "2025");
    const relayed = await allTools(url(PORTS.gateway, `/servers/${server}/mcp`), "2025");
    expect(relayed).toEqual(direct);
  });
});

test("the gateway's /mcp offers every upstream's tools, namespaced", async () => {
  const offered = (await harnesses.get("gateway")!.listTools()).map((tool) => tool.name);
  const expected = Object.entries(CONTRACT).flatMap(([server, tools]) => Object.keys(tools).map((t) => `${server}__${t}`));
  expect(offered.sort()).toEqual(expected.sort());
});

async function answers(server: string, tool: string, args: Record<string, unknown> = {}) {
  const result = await harnesses.get(server)!.callTool(tool, args);
  expect(result.isError, JSON.stringify(result.content)).toBe(false);
  expect(result).toStayUnderTokenBudget(BUDGET_TOKENS);
  expect(result).toHaveNoPII();
  expect(result).toHaveNoPromptInjection();
  return result;
}

describe("ordinary calls", () => {
  test("core", async () => {
    expect((await answers("core", "add", { a: 1, b: 2 })).structuredContent).toEqual({ sum: 3 });
    await answers("core", "echo", { text: "hello" });
    await answers("core", "mixed_content");
    expect((await harnesses.get("core")!.callTool("fail")).isError).toBe(true);
  });

  test.each([{}, { limit: 20 }, { limit: 20, mode: "keyword" }])("rag search %o stays in budget", async (options) => {
    await answers("rag", "search", { query: "How do I run the gateway tests?", ...options });
  });

  test("techstore, from search to cart", async () => {
    await answers("techstore", "search_products", { limit: 50 });
    for (const backend of ["rest", "trpc", "graphql"]) {
      await answers("techstore", "get_product", { product_id: PRODUCTS[0]!.id, backend });
    }
    // `agree` only covers the backends that answered. Nothing stands in for gRPC here.
    expect((await answers("techstore", "compare_backends")).structuredContent).toMatchObject({
      agree: true,
      results: [{ ok: true }, { ok: true }, { ok: true }, { backend: "grpc", ok: false }],
    });
    const { id } = (await answers("techstore", "create_basket")).structuredContent as { id: string };
    await answers("techstore", "add_to_cart", { basket_id: id, product_id: PRODUCTS[0]!.id, quantity: 2 });
    const cart = await answers("techstore", "show_cart", { basket_id: id });
    expect(cart.structuredContent).toMatchObject({ total: 2 * PRODUCTS[0]!.price });
  });

  test.each([
    ["interactive__book_table", {}],
    ["interactive__wizard", {}],
    ["interactive__count", { to: 3 }],
    ["tasks__slow_report", { delayMs: 10 }],
    ["tasks__required_report", { delayMs: 10 }],
    ["tasks__approval_task", {}],
    ["legacy__list_client_roots", {}],
    ["legacy__ask_model", { prompt: "hello" }],
    ["apps__show_counter", {}],
  ])("%s through the gateway, answering what it asks", async (tool, args) => {
    await answers("gateway", tool, args);
  });
});
