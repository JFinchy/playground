import { Product, PerformanceMetric } from "@techstore/types";

export type ApiStrategy = "REST" | "TRPC" | "GRAPHQL";

export interface ProductApi {
  getProducts(): Promise<Product[]>;
  getProduct(id: string): Promise<Product | null>;
}

// --- REST Adapter ---
export const restAdapter: ProductApi = {
  getProducts: async (): Promise<Product[]> => {
    const res = await fetch("http://localhost:3001/products");
    if (!res.ok) throw new Error("Failed to fetch products");
    return res.json();
  },
  getProduct: async (id: string): Promise<Product | null> => {
    const res = await fetch(`http://localhost:3001/products/${id}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error("Failed to fetch product");
    return res.json();
  },
};

// --- Telemetry (REST-only, no adapter switching) ---
export type TelemetryRow = PerformanceMetric & { id: string; createdAt: string };

export async function getTelemetry(): Promise<TelemetryRow[]> {
  const res = await fetch("http://localhost:3001/telemetry");
  if (!res.ok) throw new Error("Failed to fetch telemetry");
  return res.json();
}

// --- Factory ---
/** tRPC and Apollo are their own chunks, downloaded the first time they are picked. */
function onDemand(load: () => Promise<ProductApi>): ProductApi {
  return {
    getProducts: async () => (await load()).getProducts(),
    getProduct: async (id) => (await load()).getProduct(id),
  };
}

const trpcApi = onDemand(async () => (await import("./api-trpc")).trpcAdapter);
const graphqlApi = onDemand(async () => (await import("./api-graphql")).graphqlAdapter);

export function getApi(strategy: ApiStrategy): ProductApi {
  switch (strategy) {
    case "TRPC":
      return trpcApi;
    case "GRAPHQL":
      return graphqlApi;
    case "REST":
    default:
      return restAdapter;
  }
}
