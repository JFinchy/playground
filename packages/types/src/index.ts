import { z } from "zod";

export const ProductSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  description: z.string(),
  price: z.number().positive(),
  image: z.string().url(),
  stock: z.number().int().min(0),
});

export type Product = z.infer<typeof ProductSchema>;

export const AddToCartSchema = z.object({
  productId: z.string().uuid(),
  quantity: z.number().int().positive().default(1),
});

export type AddToCartInput = z.infer<typeof AddToCartSchema>;

export const CartItemSchema = z.object({
  id: z.string().uuid(),
  productId: z.string().uuid(),
  quantity: z.number().int().positive(),
  product: ProductSchema.optional(), // Can be expanded
});

export type CartItem = z.infer<typeof CartItemSchema>;

export const CartSchema = z.object({
  id: z.string().uuid(),
  items: z.array(CartItemSchema),
});

export type Cart = z.infer<typeof CartSchema>;

export * from "./telemetry";
export * from "./frameworks";
export * from "./scaling";
