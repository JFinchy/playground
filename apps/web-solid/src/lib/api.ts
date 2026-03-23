import { Product } from "@techstore/types";

export type ApiStrategy = "REST" | "TRPC" | "GRAPHQL";

// --- REST Adapter ---
export const restAdapter = {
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

// --- tRPC Adapter (Stub for now to avoid complex setup) ---
export const trpcAdapter = {
  getProducts: async (): Promise<Product[]> => {
    console.warn("tRPC strategy not fully implemented in Solid yet, falling back to REST");
    return restAdapter.getProducts();
  },
  getProduct: async (id: string): Promise<Product | null> => {
    return restAdapter.getProduct(id);
  },
};

// --- GraphQL Adapter (Stub for now) ---
export const graphqlAdapter = {
  getProducts: async (): Promise<Product[]> => {
    console.warn("GraphQL strategy not fully implemented in Solid yet, falling back to REST");
    return restAdapter.getProducts();
  },
  getProduct: async (id: string): Promise<Product | null> => {
    return restAdapter.getProduct(id);
  },
};

// --- Factory ---
export function getApi(strategy: ApiStrategy) {
  switch (strategy) {
    case "TRPC":
      return trpcAdapter;
    case "GRAPHQL":
      return graphqlAdapter;
    case "REST":
    default:
      return restAdapter;
  }
}
