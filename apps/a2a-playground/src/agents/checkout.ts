/** Prices a basket, takes promo codes and waits for a yes. The store has no "place order". */
import { hostAgent, type Turn } from "../a2a/host.js";
import { dataPart, textPart } from "../a2a/wire.js";
import { scriptedBrain } from "../brain.js";
import { McpTools, ToolError } from "../mcp.js";
import { Tracer } from "../trace.js";
import type { ToolAgentOptions } from "./options.js";

interface Cart {
  id: string;
  items: { product: { name: string; price: number }; quantity: number }[];
  total: number;
  promoCode: string | null;
}

interface Memory {
  cart: Cart;
}

const money = (n: number) => `$${n.toFixed(2)}`;
const summary = (cart: Cart) =>
  `${cart.items.map((i) => `${i.quantity}x ${i.product.name}`).join(", ")}, total ${money(cart.total)}` +
  (cart.promoCode ? ` with ${cart.promoCode}` : "");
const question = (cart: Cart) => `${summary(cart)}. Reply yes, no, or a promo code.`;

export function startCheckout({ port, mcpUrl, mcpName = "mcp", brain = scriptedBrain }: ToolAgentOptions) {
  const tracer = new Tracer();
  const mcp = new McpTools(mcpUrl, "checkout", mcpName, tracer);

  const finish = (turn: Turn<Memory>, cart: Cart, confirmed: boolean) => {
    const line = confirmed ? `Confirmed: basket ${cart.id} is ready at ${money(cart.total)}.` : "Declined: nothing was bought.";
    turn.artifact("receipt", textPart(line), { append: true, lastChunk: true });
    const items = cart.items.map((i) => ({ name: i.product.name, price: i.product.price, quantity: i.quantity }));
    turn.artifact("order", dataPart({ confirmed, basketId: cart.id, items, total: cart.total, promoCode: cart.promoCode }));
    turn.complete(line);
  };

  async function open(turn: Turn<Memory>) {
    const { productId, quantity = 1 } = turn.data ?? {};
    if (typeof productId !== "string") return turn.reject("Send a data part with productId and quantity.");
    turn.say("Creating a basket");
    const basket = await mcp.call("create_basket", {}, turn);
    turn.say("Adding the product");
    const cart: Cart = await mcp.call("add_to_cart", { basket_id: basket.id, product_id: productId, quantity }, turn);
    turn.memory.cart = cart;
    turn.artifact("receipt", textPart(`${summary(cart)}\n`), { lastChunk: false });
    turn.ask(question(cart));
  }

  async function reply(turn: Turn<Memory>, cart: Cart) {
    const decision = await brain.decide(turn.text);
    if (turn.signal.aborted) return;
    if (!decision) return turn.ask(question(cart));
    const basket_id = cart.id;
    if (decision.kind === "promo") {
      try {
        const discounted: Cart = await mcp.call("apply_promo", { basket_id, code: decision.code }, turn);
        turn.memory.cart = discounted;
        return turn.ask(question(discounted));
      } catch (error) {
        if (!(error instanceof ToolError)) throw error;
        return turn.ask(`${error.message} ${question(cart)}`);
      }
    }
    if (decision.kind === "decline") await mcp.call("clear_cart", { basket_id }, turn);
    finish(turn, cart, decision.kind === "confirm");
  }

  return hostAgent<Memory>(
    {
      name: "checkout",
      description: "Puts a product in a basket and confirms the price",
      skills: [{ id: "buy-product", name: "Buy a product", description: "Build a basket, apply a promo code, confirm", tags: ["store", "cart"] }],
      run: (turn) => (turn.memory.cart ? reply(turn, turn.memory.cart) : open(turn)),
    },
    port,
    tracer,
  );
}
