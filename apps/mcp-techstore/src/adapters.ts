import { createTRPCClient, httpBatchLink } from "@trpc/client";
import { z } from "zod";

export type Backend = "rest" | "trpc" | "graphql";

export const BACKENDS: readonly Backend[] = ["rest", "trpc", "graphql"];

/**
 * A product id is looked up as a URL path segment, so anything but a uuid must be refused:
 * "" asks REST for `/products/`, and the whole list comes back as one "product".
 */
export const productId = z.string().uuid();

export interface Product {
  id: string;
  name: string;
  description: string;
  price: number;
  image: string;
  stock: number;
}

export interface FetchStats {
  backend: Backend;
  ms: number;
  bytes: number;
}

export interface ProductAdapter {
  readonly backend: Backend;
  readonly endpoint: string;
  getProducts(): Promise<{ products: Product[]; stats: FetchStats }>;
  getProduct(id: string): Promise<{ product: Product | null; stats: FetchStats }>;
  health(): Promise<boolean>;
}

const REST_URL = process.env.REST_URL ?? "http://localhost:3001";
const TRPC_URL = process.env.TRPC_URL ?? "http://localhost:3002";
const GRAPHQL_URL = process.env.GRAPHQL_URL ?? "http://localhost:3003/graphql";

const LABELS: Record<Backend, string> = {
  rest: "REST",
  trpc: "tRPC",
  graphql: "GraphQL",
};

function byteLength(text: string): number {
  return Buffer.byteLength(text, "utf8");
}

function elapsed(start: number): number {
  return Math.round((performance.now() - start) * 100) / 100;
}

/** Connection failures surface as an opaque `TypeError: fetch failed` whose `cause` holds the real code. */
function isConnectionError(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current instanceof Error && !seen.has(current)) {
    seen.add(current);
    const code = (current as NodeJS.ErrnoException).code;
    if (
      code === "ECONNREFUSED" ||
      code === "ENOTFOUND" ||
      code === "ECONNRESET" ||
      code === "EHOSTUNREACH" ||
      code === "UND_ERR_CONNECT_TIMEOUT" ||
      /fetch failed|failed to fetch|network ?error/i.test(current.message)
    ) {
      return true;
    }
    current = current.cause;
  }
  return false;
}

function unreachable(backend: Backend, url: string, cause: unknown): Error {
  return new Error(
    `${LABELS[backend]} backend at ${url} is unreachable — is \`pnpm dev\` running?`,
    { cause },
  );
}

/** Rethrows connection failures as an actionable message; leaves protocol-level errors intact. */
function rethrow(backend: Backend, url: string, error: unknown): never {
  if (isConnectionError(error)) {
    throw unreachable(backend, url, error);
  }
  if (error instanceof Error) {
    throw new Error(`${LABELS[backend]} backend at ${url} failed: ${error.message}`, {
      cause: error,
    });
  }
  throw new Error(`${LABELS[backend]} backend at ${url} failed: ${String(error)}`);
}

function createRestAdapter(): ProductAdapter {
  const backend: Backend = "rest";

  async function request(path: string): Promise<{ response: Response; text: string; ms: number }> {
    const url = `${REST_URL}${path}`;
    const start = performance.now();
    let response: Response;
    try {
      response = await fetch(url);
    } catch (error) {
      throw unreachable(backend, REST_URL, error);
    }
    const text = await response.text();
    return { response, text, ms: elapsed(start) };
  }

  return {
    backend,
    endpoint: REST_URL,

    async getProducts() {
      const { response, text, ms } = await request("/products");
      if (!response.ok) {
        throw new Error(
          `REST backend at ${REST_URL} returned ${response.status} for GET /products: ${text}`,
        );
      }
      return {
        products: JSON.parse(text) as Product[],
        stats: { backend, ms, bytes: byteLength(text) },
      };
    },

    async getProduct(id: string) {
      const { response, text, ms } = await request(`/products/${encodeURIComponent(id)}`);
      const stats: FetchStats = { backend, ms, bytes: byteLength(text) };
      if (response.status === 404) {
        return { product: null, stats };
      }
      if (!response.ok) {
        throw new Error(
          `REST backend at ${REST_URL} returned ${response.status} for GET /products/${id}: ${text}`,
        );
      }
      return { product: JSON.parse(text) as Product, stats };
    },

    async health() {
      try {
        const { response } = await request("/health");
        return response.ok;
      } catch {
        return false;
      }
    },
  };
}

/** Minimal shape of the running api-trpc router — declared locally to avoid a cross-app type dependency. */
interface TrpcClient {
  getProducts: { query: () => Promise<Product[]> };
  getProduct: { query: (id: string) => Promise<Product | null> };
  health: { query: () => Promise<unknown> };
}

function createTrpcAdapter(): ProductAdapter {
  const backend: Backend = "trpc";

  // `any` is deliberate: importing AppRouter from apps/api-trpc would couple the two apps.
  const client = createTRPCClient<any>({
    links: [httpBatchLink({ url: TRPC_URL })],
  }) as unknown as TrpcClient;

  // The client hands back parsed data, so byte counts here are a re-serialization of the
  // result, not the actual wire payload (no tRPC envelope, no batching overhead).
  function stats(start: number, result: unknown): FetchStats {
    return {
      backend,
      ms: elapsed(start),
      bytes: byteLength(JSON.stringify(result ?? null)),
    };
  }

  return {
    backend,
    endpoint: TRPC_URL,

    async getProducts() {
      const start = performance.now();
      try {
        const products = await client.getProducts.query();
        return { products, stats: stats(start, products) };
      } catch (error) {
        rethrow(backend, TRPC_URL, error);
      }
    },

    async getProduct(id: string) {
      const start = performance.now();
      try {
        const product = await client.getProduct.query(id);
        return { product: product ?? null, stats: stats(start, product) };
      } catch (error) {
        rethrow(backend, TRPC_URL, error);
      }
    },

    async health() {
      try {
        await client.health.query();
        return true;
      } catch {
        return false;
      }
    },
  };
}

const PRODUCT_FIELDS = "id name description price image stock";

const PRODUCTS_QUERY = `query Products { products { ${PRODUCT_FIELDS} } }`;
const PRODUCT_QUERY = `query Product($id: String!) { product(id: $id) { ${PRODUCT_FIELDS} } }`;
const HEALTH_QUERY = "query Health { health }";

interface GraphQLResponse<T> {
  data?: T | null;
  errors?: { message: string }[];
}

function createGraphqlAdapter(): ProductAdapter {
  const backend: Backend = "graphql";

  async function execute<T>(
    query: string,
    variables: Record<string, unknown> = {},
  ): Promise<{ data: T; ms: number; bytes: number }> {
    const start = performance.now();
    let response: Response;
    try {
      response = await fetch(GRAPHQL_URL, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ query, variables }),
      });
    } catch (error) {
      throw unreachable(backend, GRAPHQL_URL, error);
    }

    const text = await response.text();
    const ms = elapsed(start);

    if (!response.ok) {
      throw new Error(
        `GraphQL backend at ${GRAPHQL_URL} returned HTTP ${response.status}: ${text}`,
      );
    }

    let body: GraphQLResponse<T>;
    try {
      body = JSON.parse(text) as GraphQLResponse<T>;
    } catch {
      throw new Error(
        `GraphQL backend at ${GRAPHQL_URL} returned a non-JSON response: ${text.slice(0, 200)}`,
      );
    }

    if (body.errors?.length) {
      throw new Error(
        `GraphQL backend at ${GRAPHQL_URL} returned errors: ${body.errors
          .map((e) => e.message)
          .join("; ")}`,
      );
    }
    if (!body.data) {
      throw new Error(`GraphQL backend at ${GRAPHQL_URL} returned no data`);
    }

    return { data: body.data, ms, bytes: byteLength(text) };
  }

  return {
    backend,
    endpoint: GRAPHQL_URL,

    async getProducts() {
      const { data, ms, bytes } = await execute<{ products: Product[] }>(PRODUCTS_QUERY);
      return { products: data.products, stats: { backend, ms, bytes } };
    },

    async getProduct(id: string) {
      const { data, ms, bytes } = await execute<{ product: Product | null }>(PRODUCT_QUERY, { id });
      return { product: data.product ?? null, stats: { backend, ms, bytes } };
    },

    async health() {
      try {
        await execute<{ health: string | null }>(HEALTH_QUERY);
        return true;
      } catch {
        return false;
      }
    },
  };
}

const factories: Record<Backend, () => ProductAdapter> = {
  rest: createRestAdapter,
  trpc: createTrpcAdapter,
  graphql: createGraphqlAdapter,
};

// Cached so the tRPC client (and its batching link) is built once per backend.
const cache = new Map<Backend, ProductAdapter>();

export function getAdapter(backend: Backend): ProductAdapter {
  const cached = cache.get(backend);
  if (cached) return cached;

  const factory = factories[backend];
  if (!factory) {
    throw new Error(`Unknown backend "${backend}" — expected one of: ${BACKENDS.join(", ")}`);
  }

  const adapter = factory();
  cache.set(backend, adapter);
  return adapter;
}
