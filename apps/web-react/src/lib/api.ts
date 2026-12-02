import { Product, PerformanceMetric } from "@techstore/types";
import { createTRPCProxyClient, httpBatchLink } from '@trpc/client';
import type { AppRouter } from '../../../../apps/api-trpc/src/router'; // We will fix this import path or type sharing
import { ApolloClient, InMemoryCache, gql, HttpLink } from '@apollo/client';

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

// --- tRPC Adapter ---
// Note: In a real monorepo, we'd export AppRouter from a shared package or the app itself.
// For now, we are importing the type directly (which works in TS monorepos).
const trpc = createTRPCProxyClient<AppRouter>({
  links: [
    httpBatchLink({
      url: 'http://localhost:3002',
    }),
  ],
});

export const trpcAdapter = {
  getProducts: async (): Promise<Product[]> => {
    // tRPC gives us auto-completion here!
    return await trpc.getProducts.query();
  },
  getProduct: async (id: string): Promise<Product | null> => {
    return await trpc.getProduct.query(id);
  },
};

// --- GraphQL Adapter ---
const client = new ApolloClient({
  link: new HttpLink({ uri: 'http://localhost:3003/graphql' }),
  cache: new InMemoryCache(),
});

const GET_PRODUCTS = gql`
  query GetProducts {
    products {
      id
      name
      description
      price
      image
      stock
    }
  }
`;

const GET_PRODUCT = gql`
  query GetProduct($id: String!) {
    product(id: $id) {
      id
      name
      description
      price
      image
      stock
    }
  }
`;

export const graphqlAdapter = {
  getProducts: async (): Promise<Product[]> => {
    const { data } = await client.query<{ products: Product[] }>({ query: GET_PRODUCTS });
    return data?.products ?? [];
  },
  getProduct: async (id: string): Promise<Product | null> => {
    const { data } = await client.query<{ product: Product | null }>({ 
      query: GET_PRODUCT,
      variables: { id }
    });
    return data?.product ?? null;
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

