import { Product } from "@techstore/types";
import { createTRPCProxyClient, httpBatchLink } from '@trpc/client';
import type { AppRouter } from '../../../../apps/api-trpc/src/router'; // We will fix this import path or type sharing
import type { ProductApi } from "./api";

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

export const trpcAdapter: ProductApi = {
  getProducts: async (): Promise<Product[]> => {
    // tRPC gives us auto-completion here!
    return await trpc.getProducts.query();
  },
  getProduct: async (id: string): Promise<Product | null> => {
    return await trpc.getProduct.query(id);
  },
};
