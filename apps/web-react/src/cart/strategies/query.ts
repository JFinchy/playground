/**
 * TanStack Query as the store, server-state style: the cart is cached query
 * data, adding is an optimistic mutation against a fake server that rolls back
 * on failure, and `select` keeps each component on its own slice.
 */
import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import type { Product } from "@techstore/types";
import {
  PROMO_DELAY_MS, RESERVATION_SECONDS, settlePromo, countOf, delay, noPromo, subtotalOf, ticked,
  withAdded, without, type CartState,
} from "../model";
import { createTicker, loadCart, saveCart } from "../storage";
import { queryClient } from "../../lib/query-client";
import type { CartActions, CartStrategy } from "../types";

const KEY = "cart-query";
const QUERY_KEY = ["cart"];
/** Short enough to land before the first timer tick. */
const SERVER_MS = 200;

queryClient.setQueryDefaults(QUERY_KEY, { staleTime: Infinity, gcTime: Infinity });
queryClient.setQueryData<CartState>(QUERY_KEY, loadCart(KEY));

const current = () => queryClient.getQueryData<CartState>(QUERY_KEY)!;

function update(change: (cart: CartState) => CartState) {
  queryClient.setQueryData<CartState>(QUERY_KEY, change(current()));
  saveCart(KEY, current());
  syncTicker();
}

const syncTicker = createTicker(
  () => current().secondsRemaining !== null,
  () => update(ticked),
);
syncTicker();

async function postAdd(product: Product) {
  await delay(SERVER_MS);
  if (product.name.toLowerCase().includes("fail")) throw new Error("Failed to add item to cart (simulated)");
}

function useCartSlice<T>(select: (cart: CartState) => T): T {
  return useQuery({ queryKey: QUERY_KEY, queryFn: current, select }).data!;
}

async function applyPromo(code: string) {
  update((s) => ({ ...s, promo: { ...s.promo, status: "validating" } }));
  await delay(PROMO_DELAY_MS);
  update((s) => ({ ...s, promo: settlePromo(s.promo, code, subtotalOf(s.items)) }));
}

const remove = (productId: string) => update((s) => ({ ...s, items: without(s.items, productId) }));
const resetPromo = () => update((s) => ({ ...s, promo: noPromo() }));

export default {
  useCount: () => useCartSlice((s) => countOf(s.items)),
  useItems: () => useCartSlice((s) => s.items),
  useSubtotal: () => useCartSlice((s) => subtotalOf(s.items)),
  usePromo: () => useCartSlice((s) => s.promo),
  useSecondsRemaining: () => useCartSlice((s) => s.secondsRemaining),
  useActions: (): CartActions => {
    const { mutate } = useMutation({
      mutationFn: postAdd,
      onMutate: (product) =>
        update((s) => ({
          ...s,
          items: withAdded(s.items, product),
          secondsRemaining: s.secondsRemaining ?? RESERVATION_SECONDS,
        })),
      onError: (_error, product) =>
        update((s) => ({
          ...s,
          items: s.items
            .map((l) => (l.product.id === product.id ? { ...l, quantity: l.quantity - 1 } : l))
            .filter((l) => l.quantity > 0),
        })),
    });
    const add = useCallback((product: Product) => mutate(product), [mutate]);
    return useMemo(() => ({ add, remove, applyPromo, resetPromo }), [add]);
  },
} satisfies CartStrategy;
