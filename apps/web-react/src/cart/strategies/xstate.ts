/**
 * XState: the reservation and the promo check as a statechart. The timer and the
 * fake promo round trip are delayed transitions, so there is no interval or
 * await to manage by hand.
 *
 *   empty ──add──▶ reserved { clock: ticking } { promo: idle → validating → valid | invalid }
 *     ▲                    │
 *     └──── expired ───────┘
 */
import { useSelector } from "@xstate/react";
import type { Product } from "@techstore/types";
import { assign, createActor, setup } from "xstate";
import {
  PROMO_DELAY_MS, RESERVATION_SECONDS, checkPromo, countOf, emptyCart, noPromo, subtotalOf,
  withAdded, without, type CartState,
} from "../model";
import { loadCart, saveCart } from "../storage";
import type { CartActions, CartStrategy } from "../types";

const KEY = "cart-xstate";

type Context = CartState & { input: string };
type Event =
  | { type: "add"; product: Product }
  | { type: "remove"; productId: string }
  | { type: "applyPromo"; code: string }
  | { type: "resetPromo" };

const machine = setup({
  types: { context: {} as Context, events: {} as Event, input: {} as CartState },
  delays: { second: 1000, promoCheck: PROMO_DELAY_MS },
  guards: {
    isReserved: ({ context }) => context.secondsRemaining !== null,
    isExpired: ({ context }) => context.secondsRemaining! <= 0,
    hasCode: ({ context }) => context.promo.code !== null,
  },
  actions: {
    add: assign(({ context }, product: Product) => ({
      items: withAdded(context.items, product),
      secondsRemaining: context.secondsRemaining ?? RESERVATION_SECONDS,
    })),
  },
}).createMachine({
  context: ({ input }) => ({ ...input, input: "" }),
  initial: "restoring",
  on: {
    remove: { actions: assign({ items: ({ context, event }) => without(context.items, event.productId) }) },
  },
  states: {
    restoring: { always: [{ guard: "isReserved", target: "reserved" }, { target: "empty" }] },
    empty: {
      on: { add: { target: "reserved", actions: { type: "add", params: ({ event }) => event.product } } },
    },
    reserved: {
      type: "parallel",
      on: { add: { actions: { type: "add", params: ({ event }) => event.product } } },
      states: {
        clock: {
          initial: "ticking",
          states: {
            ticking: {
              after: {
                second: [
                  { guard: "isExpired", target: "#expired" },
                  {
                    target: "ticking",
                    reenter: true,
                    actions: assign({ secondsRemaining: ({ context }) => context.secondsRemaining! - 1 }),
                  },
                ],
              },
            },
          },
        },
        promo: {
          initial: "restoring",
          on: {
            applyPromo: {
              target: ".validating",
              actions: assign({
                input: ({ event }) => event.code,
                promo: ({ context }) => ({ ...context.promo, status: "validating" as const }),
              }),
            },
            resetPromo: { target: ".idle", actions: assign({ promo: noPromo }) },
          },
          states: {
            restoring: { always: [{ guard: "hasCode", target: "valid" }, { target: "idle" }] },
            idle: {},
            validating: {
              after: {
                promoCheck: {
                  target: "checked",
                  actions: assign({
                    promo: ({ context }) => checkPromo(context.input, subtotalOf(context.items)),
                  }),
                },
              },
            },
            checked: {
              always: [{ guard: "hasCode", target: "valid" }, { target: "invalid" }],
            },
            valid: {},
            invalid: {},
          },
        },
      },
    },
    expired: { id: "expired", entry: assign(emptyCart), always: "empty" },
  },
});

const actor = createActor(machine, { input: loadCart(KEY) });
actor.subscribe(({ context }) => saveCart(KEY, context));
actor.start();

const useCart = <T>(select: (context: Context) => T) => useSelector(actor, (s) => select(s.context));

const actions: CartActions = {
  add: (product) => actor.send({ type: "add", product }),
  remove: (productId) => actor.send({ type: "remove", productId }),
  applyPromo: (code) => actor.send({ type: "applyPromo", code }),
  resetPromo: () => actor.send({ type: "resetPromo" }),
};

export default {
  useCount: () => useCart((c) => countOf(c.items)),
  useItems: () => useCart((c) => c.items),
  useSubtotal: () => useCart((c) => subtotalOf(c.items)),
  usePromo: () => useCart((c) => c.promo),
  useSecondsRemaining: () => useCart((c) => c.secondsRemaining),
  useActions: () => actions,
} satisfies CartStrategy;
