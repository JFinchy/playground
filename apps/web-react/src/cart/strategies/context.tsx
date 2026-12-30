/**
 * Reducer + Context, split into a state context and an actions context as the
 * React docs suggest, so a component that only adds does not re-render.
 * Anything that reads state re-renders on every change, ticks included.
 */
import { createContext, useContext, useEffect, useMemo, useReducer, type ReactNode } from "react";
import type { Product } from "@techstore/types";
import {
  PROMO_DELAY_MS, RESERVATION_SECONDS, settlePromo, countOf, delay, noPromo, subtotalOf, ticked,
  withAdded, without, type CartState,
} from "../model";
import { loadCart, saveCart } from "../storage";
import type { CartActions, CartStrategy } from "../types";

const KEY = "cart-context";

type Action =
  | { type: "add"; product: Product }
  | { type: "remove"; productId: string }
  | { type: "tick" }
  | { type: "promo/validating" }
  | { type: "promo/check"; code: string }
  | { type: "promo/reset" };

function reducer(state: CartState, action: Action): CartState {
  switch (action.type) {
    case "add":
      return {
        ...state,
        items: withAdded(state.items, action.product),
        secondsRemaining: state.secondsRemaining ?? RESERVATION_SECONDS,
      };
    case "remove":
      return { ...state, items: without(state.items, action.productId) };
    case "tick":
      return ticked(state);
    case "promo/validating":
      return { ...state, promo: { ...state.promo, status: "validating" } };
    case "promo/check":
      return { ...state, promo: settlePromo(state.promo, action.code, subtotalOf(state.items)) };
    case "promo/reset":
      return { ...state, promo: noPromo() };
  }
}

const StateContext = createContext<CartState | null>(null);
const ActionsContext = createContext<CartActions | null>(null);

function Provider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, KEY, loadCart);

  useEffect(() => saveCart(KEY, state), [state]);

  const running = state.secondsRemaining !== null;
  useEffect(() => {
    if (!running) return;
    const interval = setInterval(() => dispatch({ type: "tick" }), 1000);
    return () => clearInterval(interval);
  }, [running]);

  const actions = useMemo<CartActions>(
    () => ({
      add: (product) => dispatch({ type: "add", product }),
      remove: (productId) => dispatch({ type: "remove", productId }),
      applyPromo: async (code) => {
        dispatch({ type: "promo/validating" });
        await delay(PROMO_DELAY_MS);
        dispatch({ type: "promo/check", code });
      },
      resetPromo: () => dispatch({ type: "promo/reset" }),
    }),
    [],
  );

  return (
    <ActionsContext.Provider value={actions}>
      <StateContext.Provider value={state}>{children}</StateContext.Provider>
    </ActionsContext.Provider>
  );
}

function useCartState() {
  const state = useContext(StateContext);
  if (!state) throw new Error("No cart provider");
  return state;
}

export default {
  Provider,
  useCount: () => countOf(useCartState().items),
  useItems: () => useCartState().items,
  useSubtotal: () => subtotalOf(useCartState().items),
  usePromo: () => useCartState().promo,
  useSecondsRemaining: () => useCartState().secondsRemaining,
  useActions: () => {
    const actions = useContext(ActionsContext);
    if (!actions) throw new Error("No cart provider");
    return actions;
  },
} satisfies CartStrategy;
