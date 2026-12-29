/** The cart stores web-react ships; mirrors apps/web-react/src/cart/index.tsx. */
export const STRATEGY_NAMES = [
  "context", "zustand", "query", "external", "xstate", "jotai", "redux", "mobx", "valtio", "signals",
] as const;

export type Strategy = (typeof STRATEGY_NAMES)[number];

/** `STRATEGIES=context,xstate` narrows the run; unset or `all` means every store. */
export function selectedStrategies(value = process.env.STRATEGIES): Strategy[] {
  const only = value?.split(",").map((s) => s.trim()).filter(Boolean);
  if (!only?.length || only.includes("all")) return [...STRATEGY_NAMES];
  const unknown = only.filter((s) => !(STRATEGY_NAMES as readonly string[]).includes(s));
  if (unknown.length) {
    throw new Error(`Unknown strategy: ${unknown.join(", ")}. Known: ${STRATEGY_NAMES.join(", ")}`);
  }
  return STRATEGY_NAMES.filter((s) => only.includes(s));
}
