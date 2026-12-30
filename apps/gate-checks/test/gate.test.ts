/**
 * Limits of the vendored gate packages that these checks and the gateway work around.
 * Each test states what gate does today: when one fails after a rebuild, gate has
 * changed and the workaround can be revisited.
 */
import { createMcpHarness, DefaultRegexPiiScanner } from "@gate/mcp";
import { expect, test } from "vitest";
import { PORTS, url } from "../src/config.js";

const found = (payload: unknown) => new DefaultRegexPiiScanner().scan(payload).map((finding) => finding.entityType);

test("reads an all-digit UUID as a card number", () => {
  expect(found("00000000-0000-4000-8000-000000000003")).toEqual(["CREDIT_CARD"]);
});

test("does not look at numbers", () => {
  expect(found({ card: 4111111111111111 })).toEqual([]);
  expect(found({ card: "4111111111111111" })).toEqual(["CREDIT_CARD"]);
});

test("its harness lists only the first page of tools", async () => {
  const harness = await createMcpHarness({ transport: "http", url: url(PORTS.dummies) });
  try {
    // The core dummy has nine tools, three to a page.
    expect(await harness.listTools()).toHaveLength(3);
  } finally {
    await harness.close();
  }
});
