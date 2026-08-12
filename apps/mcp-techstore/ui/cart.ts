import { App } from "@modelcontextprotocol/ext-apps";

/** Mirrors the Cart shape from src/cart.ts, which arrives as structuredContent. */
interface CartItem {
  product: { id: string; name: string; price: number; image: string };
  quantity: number;
}
interface Cart {
  id: string;
  items: CartItem[];
  subtotal: number;
  discount: number;
  total: number;
  promoCode: string | null;
}

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const nodes = {
  handle: el("handle"),
  items: el("items"),
  empty: el("empty"),
  summary: el("summary"),
  subtotal: el("subtotal"),
  discount: el("discount"),
  discountRow: el("discount-row"),
  discountLabel: el("discount-label"),
  total: el("total"),
  promoInput: el<HTMLInputElement>("promo-input"),
  promoApply: el<HTMLButtonElement>("promo-apply"),
  promoClear: el<HTMLButtonElement>("promo-clear"),
  status: el("status"),
};

let cart: Cart | null = null;
let busy = false;

const money = (n: number): string => `$${n.toFixed(2)}`;

function setStatus(text: string, kind: "" | "ok" | "error" = ""): void {
  nodes.status.textContent = text;
  nodes.status.className = `status ${kind}`;
}

function setBusy(next: boolean): void {
  busy = next;
  for (const b of document.querySelectorAll("button")) b.disabled = next;
  nodes.promoInput.disabled = next;
  if (!next) nodes.promoClear.hidden = !cart?.promoCode;
}

function render(): void {
  if (!cart) return;

  nodes.handle.textContent = cart.id;
  nodes.items.replaceChildren();

  for (const item of cart.items) {
    const row = document.createElement("div");
    row.className = "item";

    const img = document.createElement("img");
    img.src = item.product.image;
    img.alt = "";
    img.loading = "lazy";

    const meta = document.createElement("div");
    meta.className = "meta";
    const name = document.createElement("div");
    name.className = "name";
    name.textContent = item.product.name;
    const unit = document.createElement("div");
    unit.className = "unit";
    unit.textContent = `${money(item.product.price)} each`;
    meta.append(name, unit);

    const qty = document.createElement("div");
    qty.className = "qty";
    const line = document.createElement("span");
    line.className = "line";
    line.textContent = money(item.product.price * item.quantity);
    const count = document.createElement("span");
    count.className = "unit";
    count.textContent = `x${item.quantity}`;
    const remove = document.createElement("button");
    remove.className = "link";
    remove.textContent = "remove";
    remove.addEventListener("click", () => void removeItem(item.product.id));
    qty.append(count, line, remove);

    row.append(img, meta, qty);
    nodes.items.append(row);
  }

  const empty = cart.items.length === 0;
  nodes.empty.hidden = !empty;
  nodes.summary.hidden = empty;

  nodes.subtotal.textContent = money(cart.subtotal);
  nodes.total.textContent = money(cart.total);
  nodes.discountRow.hidden = cart.discount <= 0;
  nodes.discountLabel.textContent = cart.promoCode ? `Discount (${cart.promoCode})` : "Discount";
  nodes.discount.textContent = `-${money(cart.discount)}`;
  nodes.promoClear.hidden = !cart.promoCode;
  nodes.promoInput.hidden = Boolean(cart.promoCode);
  nodes.promoApply.hidden = Boolean(cart.promoCode);
}

/**
 * Every mutation goes back through the MCP server as a real tool call — the same
 * tools the model uses. The iframe holds no authoritative state; it re-renders
 * from whatever structuredContent comes back.
 */
async function call(name: string, args: Record<string, unknown>): Promise<void> {
  if (busy || !cart) return;
  setBusy(true);
  setStatus("");
  try {
    const result = await app.callServerTool({ name, arguments: { basket_id: cart.id, ...args } });
    const text = (result.content ?? [])
      .filter((b): b is { type: "text"; text: string } => b.type === "text")
      .map((b) => b.text)
      .join("\n");

    if (result.isError) {
      setStatus(text || "Something went wrong.", "error");
      return;
    }
    if (result.structuredContent) {
      cart = result.structuredContent as unknown as Cart;
      render();
    }
  } catch (err) {
    setStatus(err instanceof Error ? err.message : String(err), "error");
  } finally {
    setBusy(false);
  }
}

const removeItem = (productId: string): Promise<void> =>
  call("remove_from_cart", { product_id: productId });

nodes.promoApply.addEventListener("click", () => {
  const code = nodes.promoInput.value.trim();
  if (!code) {
    setStatus("Enter a promo code first.", "error");
    return;
  }
  void call("apply_promo", { code });
});

nodes.promoInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") nodes.promoApply.click();
});

nodes.promoClear.addEventListener("click", () => void call("reset_promo", {}));

const app = new App({ name: "TechStore Cart", version: "0.1.0" }, {});

// Must be assigned BEFORE connect(): toolresult is a one-shot event, and the SDK
// warns and drops it if a handler is registered after the initialize handshake.
app.ontoolresult = (result) => {
  if (result.structuredContent) {
    cart = result.structuredContent as unknown as Cart;
    render();
  } else {
    setStatus("No cart data was returned.", "error");
  }
};

app.connect().catch((err: unknown) => {
  setStatus(
    `Could not connect to the host: ${err instanceof Error ? err.message : String(err)}`,
    "error",
  );
});
