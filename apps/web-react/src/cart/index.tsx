import type { FunctionComponent, ReactNode } from "react";
import type { CartStrategy } from "./types";

export type { CartActions, CartStrategy } from "./types";

/** Each store is its own chunk, so only the one in use is downloaded or runs. */
const loaders = {
  context: () => import("./strategies/context"),
  zustand: () => import("./strategies/zustand"),
  query: () => import("./strategies/query"),
  external: () => import("./strategies/external"),
  xstate: () => import("./strategies/xstate"),
  jotai: () => import("./strategies/jotai"),
  redux: () => import("./strategies/redux"),
  mobx: () => import("./strategies/mobx"),
  valtio: () => import("./strategies/valtio"),
  signals: () => import("./strategies/signals"),
} satisfies Record<string, () => Promise<{ default: CartStrategy }>>;

export type StrategyName = keyof typeof loaders;

export const STRATEGIES: Record<StrategyName, string> = {
  context: "Context",
  zustand: "Zustand",
  query: "TanStack Query",
  external: "useSyncExternalStore",
  xstate: "XState",
  jotai: "Jotai",
  redux: "Redux Toolkit",
  mobx: "MobX",
  valtio: "Valtio",
  signals: "Signals",
};

const REMEMBERED = "cart-strategy";
const isStrategy = (name: string | null): name is StrategyName => !!name && name in loaders;

/** `?strategy=` wins and is remembered for the tab, so a reload keeps the same cart. */
function requested(): StrategyName {
  const fromUrl = new URLSearchParams(window.location.search).get("strategy");
  if (isStrategy(fromUrl)) {
    sessionStorage.setItem(REMEMBERED, fromUrl);
    return fromUrl;
  }
  const remembered = sessionStorage.getItem(REMEMBERED);
  return isStrategy(remembered) ? remembered : "context";
}

export const strategyName: StrategyName = requested();

let loaded: CartStrategy | undefined;

/** Call once, before the first render. */
export async function loadStrategy() {
  loaded = (await loaders[strategyName]()).default;
}

function strategy(): CartStrategy {
  if (!loaded) throw new Error("loadStrategy() has not finished");
  return loaded;
}

/** Changing store means a fresh page: a running store cannot be unloaded. */
export function switchStrategy(name: StrategyName) {
  sessionStorage.setItem(REMEMBERED, name);
  const url = new URL(window.location.href);
  url.searchParams.set("strategy", name);
  window.location.assign(url);
}

/* The loaded strategy never changes, so these call the same hooks on every render. */
export const useCount = () => strategy().useCount();
export const useItems = () => strategy().useItems();
export const useSubtotal = () => strategy().useSubtotal();
export const usePromo = () => strategy().usePromo();
export const useSecondsRemaining = () => strategy().useSecondsRemaining();
export const useCartActions = () => strategy().useActions();

export function CartRoot({ children }: { children: ReactNode }) {
  const Provider = strategy().Provider;
  return Provider ? <Provider>{children}</Provider> : <>{children}</>;
}

/** Wrap a component that reads the cart. */
export function connected<P extends object>(component: FunctionComponent<P>): FunctionComponent<P> {
  let wrapped: FunctionComponent<P> | undefined;
  return function Connected(props: P) {
    wrapped ??= strategy().observer?.(component) ?? component;
    const Component = wrapped;
    return <Component {...props} />;
  };
}
