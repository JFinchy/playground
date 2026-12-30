import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  McpServer,
  ProtocolError,
  ProtocolErrorCode,
  ResourceTemplate,
  type ReadResourceResult,
} from "@modelcontextprotocol/server";
import {
  buildClientSchema,
  getIntrospectionQuery,
  printSchema,
  type IntrospectionQuery,
} from "graphql";
import { getAdapter, productId } from "./adapters.js";

const GRAPHQL_URL = process.env.GRAPHQL_URL ?? "http://localhost:3003/graphql";

const PRISMA_SCHEMA_PATH = "packages/db/prisma/schema.prisma";
const TRPC_ROUTER_PATH = "apps/api-trpc/src/router.ts";
const PROTO_PATH = "apps/api-grpc/proto/techstore/v1/techstore.proto";

function body(uri: URL, mimeType: string, text: string): ReadResourceResult {
  return { contents: [{ uri: uri.href, mimeType, text }] };
}

let repoRoot: string | null | undefined;

// This module reads files out of sibling workspace packages, and it runs both from
// `src/` under tsx and from the bundled `dist/` after tsup — so the depth of `../`
// hops differs between the two. Walking up to the pnpm workspace marker is stable
// under either layout.
function findRepoRoot(): string | null {
  if (repoRoot !== undefined) return repoRoot;

  let dir = import.meta.dirname;
  for (;;) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) {
      repoRoot = dir;
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  repoRoot = null;
  return null;
}

/** Never throws: a missing root or unreadable file becomes an explanatory body. */
async function readRepoFile(relativePath: string): Promise<string> {
  const root = findRepoRoot();
  if (root === null) {
    return (
      `Could not read ${relativePath}: no pnpm-workspace.yaml was found in any parent ` +
      `directory of ${import.meta.dirname}, so the repository root is unknown.`
    );
  }

  const absolute = resolve(root, relativePath);
  try {
    return await readFile(absolute, "utf8");
  } catch (error) {
    return `Could not read ${absolute}: ${error instanceof Error ? error.message : String(error)}`;
  }
}

// graphql-js v17 made the meta-schema's `includeDeprecated` arguments non-null, so a v17
// server rejects the conservative default query — while a pre-v17 server rejects the query
// that supplies them. Try the modern shape first, then fall back.
const INTROSPECTION_QUERIES: readonly string[] = [
  getIntrospectionQuery({
    specifiedByUrl: true,
    directiveIsRepeatable: true,
    schemaDescription: true,
    inputValueDeprecation: true,
    experimentalDirectiveDeprecation: true,
    oneOf: true,
  }),
  getIntrospectionQuery(),
];

type IntrospectionAttempt =
  | { sdl: string }
  | { error: string; retryable: boolean };

async function attemptIntrospection(query: string): Promise<IntrospectionAttempt> {
  let response: Response;
  try {
    response = await fetch(GRAPHQL_URL, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ query }),
    });
  } catch (error) {
    return {
      retryable: false,
      error: [
        "# GraphQL SDL unavailable.",
        `# This resource introspects the running server at ${GRAPHQL_URL}, which is unreachable.`,
        "# Start the backends (`pnpm dev`) and read this resource again.",
        `# ${error instanceof Error ? error.message : String(error)}`,
      ].join("\n"),
    };
  }

  const text = await response.text();
  if (!response.ok) {
    return {
      retryable: true,
      error: `# GraphQL introspection failed: ${GRAPHQL_URL} returned HTTP ${response.status}.\n# ${text.slice(0, 500)}`,
    };
  }

  let payload: { data?: IntrospectionQuery | null; errors?: { message: string }[] };
  try {
    payload = JSON.parse(text) as typeof payload;
  } catch {
    return {
      retryable: false,
      error: `# GraphQL introspection failed: ${GRAPHQL_URL} returned a non-JSON response.\n# ${text.slice(0, 500)}`,
    };
  }

  if (payload.errors?.length) {
    const messages = [...new Set(payload.errors.map((e) => e.message))].join("; ");
    return { retryable: true, error: `# GraphQL introspection failed: ${messages}` };
  }
  if (!payload.data) {
    return { retryable: true, error: `# GraphQL introspection failed: ${GRAPHQL_URL} returned no data.` };
  }

  try {
    return { sdl: printSchema(buildClientSchema(payload.data)) };
  } catch (error) {
    return {
      retryable: true,
      error: `# GraphQL introspection result could not be turned into SDL: ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }
}

// Fetched live rather than read from apps/api-graphql source: a GraphQL server's contract
// is introspectable at runtime, and that property is precisely what this resource exists
// to demonstrate against the other paradigms.
async function introspectGraphqlSdl(): Promise<string> {
  let lastError = `# GraphQL introspection failed against ${GRAPHQL_URL}.`;
  for (const query of INTROSPECTION_QUERIES) {
    const attempt = await attemptIntrospection(query);
    if ("sdl" in attempt) return attempt.sdl;
    lastError = attempt.error;
    if (!attempt.retryable) break;
  }
  return lastError;
}

const TRPC_HEADER = [
  "// tRPC has no runtime-introspectable schema: there is no equivalent of GraphQL's",
  "// introspection query to ask the server what it serves. The contract IS the TypeScript",
  "// source below, shared with clients as types at compile time — that is the trade-off.",
  "",
].join("\n");

// api-rest is plain Express with no schema layer, so nothing generates a spec for it.
// This document is hand-maintained here and must be kept in step with apps/api-rest/src/app.ts.
const OPENAPI_DOCUMENT = {
  openapi: "3.1.0",
  info: {
    title: "TechStore REST API",
    version: "0.1.0",
    description:
      "The REST face of the TechStore playground catalogue. This document is hand-authored " +
      "for the playground because api-rest is plain Express and does not currently generate " +
      "an OpenAPI spec of its own — unlike the GraphQL API, whose SDL is introspected live. " +
      "Keep it in sync with apps/api-rest/src/app.ts.",
  },
  servers: [{ url: "http://localhost:3001", description: "Local api-rest dev server" }],
  paths: {
    "/health": {
      get: {
        operationId: "getHealth",
        summary: "Liveness probe.",
        responses: {
          "200": {
            description: "The service is up.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: { status: { type: "string" }, service: { type: "string" } },
                  required: ["status", "service"],
                },
              },
            },
          },
        },
      },
    },
    "/products": {
      get: {
        operationId: "listProducts",
        summary: "List the full product catalogue.",
        description:
          "Returns every product. There is no pagination, filtering, or field selection — " +
          "compare with the GraphQL API, where the client picks the fields it wants.",
        responses: {
          "200": {
            description: "The full catalogue.",
            content: {
              "application/json": {
                schema: { type: "array", items: { $ref: "#/components/schemas/Product" } },
              },
            },
          },
        },
      },
    },
    "/products/{id}": {
      get: {
        operationId: "getProduct",
        summary: "Fetch a single product by id.",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            description: "The product's uuid.",
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          "200": {
            description: "The product.",
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/Product" } },
            },
          },
          "404": {
            description: "No product with that id.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: { error: { type: "string" } },
                  required: ["error"],
                },
              },
            },
          },
        },
      },
    },
  },
  components: {
    schemas: {
      Product: {
        type: "object",
        description: "Mirrors the Prisma `Product` model shared by all four APIs.",
        properties: {
          id: { type: "string", format: "uuid" },
          name: { type: "string" },
          description: { type: "string" },
          price: { type: "number" },
          image: { type: "string" },
          stock: { type: "integer", default: 0 },
        },
        required: ["id", "name", "description", "price", "image", "stock"],
      },
    },
  },
} as const;

export function registerResources(server: McpServer): void {
  server.registerResource(
    "prisma-schema",
    "techstore://schema/prisma",
    {
      title: "Prisma schema",
      description:
        "The Prisma data model at packages/db/prisma/schema.prisma — the single source of " +
        "truth that the REST, tRPC, GraphQL and gRPC APIs all serve.",
      mimeType: "text/plain",
    },
    async (uri) => body(uri, "text/plain", await readRepoFile(PRISMA_SCHEMA_PATH)),
  );

  server.registerResource(
    "graphql-schema",
    "techstore://schema/graphql",
    {
      title: "GraphQL SDL (live introspection)",
      description:
        `The GraphQL contract, printed from a live introspection query against ${GRAPHQL_URL}. ` +
        "Unlike the others, this schema is discovered at runtime rather than read from a file.",
      mimeType: "text/plain",
    },
    async (uri) => body(uri, "text/plain", await introspectGraphqlSdl()),
  );

  server.registerResource(
    "trpc-schema",
    "techstore://schema/trpc",
    {
      title: "tRPC router source",
      description:
        "apps/api-trpc/src/router.ts. tRPC's contract is its TypeScript source — there is " +
        "nothing to introspect at runtime, so the source is the schema.",
      mimeType: "text/plain",
    },
    async (uri) => body(uri, "text/plain", TRPC_HEADER + (await readRepoFile(TRPC_ROUTER_PATH))),
  );

  server.registerResource(
    "grpc-schema",
    "techstore://schema/proto",
    {
      title: "gRPC service definition (.proto)",
      description:
        "apps/api-grpc's techstore.proto. The contract is written first, and both the server " +
        "and its clients are generated from it.",
      mimeType: "text/plain",
    },
    async (uri) => body(uri, "text/plain", await readRepoFile(PROTO_PATH)),
  );

  server.registerResource(
    "openapi-schema",
    "techstore://schema/openapi",
    {
      title: "REST OpenAPI 3.1 document",
      description:
        "A hand-authored OpenAPI 3.1 description of the api-rest routes (GET /health, " +
        "GET /products, GET /products/{id}). api-rest generates no spec of its own.",
      mimeType: "application/json",
    },
    (uri) => body(uri, "application/json", JSON.stringify(OPENAPI_DOCUMENT, null, 2)),
  );

  const productTemplate = new ResourceTemplate("techstore://product/{id}", {
    list: async () => {
      try {
        const { products } = await getAdapter("rest").getProducts();
        return {
          resources: products.slice(0, 20).map((product) => ({
            uri: `techstore://product/${product.id}`,
            name: product.name,
            mimeType: "application/json",
          })),
        };
      } catch {
        // A down backend means "nothing to list", not a failed resources/list call.
        return { resources: [] };
      }
    },
  });

  server.registerResource(
    "product",
    productTemplate,
    {
      title: "Product",
      description:
        "A single product as JSON, fetched over the REST backend. Ids come from the " +
        "resource listing or from search_products.",
      mimeType: "application/json",
    },
    async (uri, variables) => {
      const raw = variables.id;
      const id = Array.isArray(raw) ? raw[0] : raw;
      // Refused without quoting the URI, which can be any length.
      if (!productId.safeParse(id).success) {
        throw new ProtocolError(ProtocolErrorCode.InvalidParams, "A product id is a uuid.");
      }

      try {
        const { product } = await getAdapter("rest").getProduct(id as string);
        if (!product) {
          return body(uri, "text/plain", `No product with id ${id}.`);
        }
        return body(uri, "application/json", JSON.stringify(product, null, 2));
      } catch (error) {
        return body(
          uri,
          "text/plain",
          `Could not read product ${id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    },
  );
}
