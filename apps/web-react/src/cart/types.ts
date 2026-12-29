import type { ComponentType, FunctionComponent, ReactNode } from "react";
import type { Product } from "@techstore/types";
import type { Line, Promo } from "./model";

export interface CartActions {
  add(product: Product): void;
  remove(productId: string): void;
  applyPromo(code: string): void;
  resetPromo(): void;
}

/**
 * What a store has to provide. It is a set of narrow hooks, not one `useCart()`
 * object, so that each library can subscribe a component to only what it reads.
 */
export interface CartStrategy {
  /** Wraps the app. Only some libraries need one. */
  Provider?: ComponentType<{ children: ReactNode }>;
  /** Wraps every component that reads the cart (MobX `observer`, signal tracking). */
  observer?: <P extends object>(component: FunctionComponent<P>) => FunctionComponent<P>;
  useCount(): number;
  useItems(): readonly Line[];
  useSubtotal(): number;
  usePromo(): Readonly<Promo>;
  useSecondsRemaining(): number | null;
  useActions(): CartActions;
}
