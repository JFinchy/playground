/**
 * TechStore with no framework: the benchmark baseline (`pnpm bench` reports
 * every other app's overhead over this one). Same markup as web-react, checked
 * by `pnpm parity`. Pages are built once from template strings; after that a
 * cart change patches only the nodes that show it (badge, one drawer row,
 * totals), which is about as little DOM work as the page allows.
 */
import "./index.css";
import { scaleProducts, type Product } from "@techstore/types";
import { initDevtools } from "@techstore/devtools";
import { initWebMcp } from "@techstore/webmcp/lazy";
import { initPerformanceTracker } from "@techstore/types";
import * as store from "./cart";

initPerformanceTracker("vanilla");
initDevtools("vanilla");
void initWebMcp();

const API = "http://localhost:3001";
const STRATEGY = "Plain DOM";

const esc = (s: unknown) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const money = (n: number) => n.toFixed(2);
const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector<T>(sel)!;

// ------------------------------------------------------------------ data

let catalogue: Promise<Product[]> | undefined;
function products(): Promise<Product[]> {
  catalogue ??= fetch(`${API}/products`)
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    })
    .catch((err) => {
      catalogue = undefined; // try again on the next visit
      throw err;
    });
  return catalogue;
}

async function product(id: string): Promise<Product | null> {
  const res = await fetch(`${API}/products/${encodeURIComponent(id)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// ----------------------------------------------------------------- shell

const CART_ICON =
  "M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z";

$("#root").innerHTML = `
<div class="min-h-screen flex flex-col bg-gray-50 text-gray-900">
  <header class="bg-white border-b sticky top-0 z-10 transition-colors duration-300">
    <div class="container mx-auto px-4 h-16 flex justify-between items-center">
      <div class="flex items-center gap-8">
        <h1 class="text-xl font-black tracking-tight text-blue-600">
          TechStore <span class="font-light text-gray-500">Vanilla</span>
        </h1>
        <nav class="hidden md:flex gap-4">
          <a href="/" data-link class="text-sm font-medium text-gray-600 hover:text-blue-600">Shop</a>
        </nav>
      </div>
      <div class="flex items-center gap-4">
        <button id="open-cart" aria-label="Open cart" aria-labelledby="open-cart badge" class="relative p-2 text-gray-600 hover:text-blue-600 transition-colors group">
          <div class="relative">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="${CART_ICON}" />
            </svg>
            <span id="badge" hidden class="absolute -top-2 -right-2 bg-red-600 text-white text-[10px] font-bold h-5 w-5 flex items-center justify-center rounded-full shadow-sm border-2 border-white"></span>
          </div>
        </button>
      </div>
    </div>
  </header>

  <main id="main" class="flex-1 container mx-auto px-4 py-8"></main>

  <div id="drawer" role="dialog" aria-modal="true" aria-labelledby="cart-title" inert class="fixed inset-y-0 right-0 w-96 bg-white shadow-xl transform transition-transform duration-300 ease-in-out z-50 flex flex-col translate-x-full">
    <div class="p-4 border-b flex justify-between items-center bg-gray-50">
      <h2 id="cart-title" class="text-xl font-bold">Shopping Cart</h2>
      <button id="close-cart" class="text-gray-500 hover:text-black">Close</button>
    </div>
    <div id="timer" hidden class="bg-orange-100 text-orange-800 p-2 text-center font-bold text-sm">
      Time Remaining: <span id="timer-text"></span>
    </div>
    <div class="p-2 bg-blue-100 text-blue-800 text-xs font-mono text-center">
      Active Strategy: <span class="font-bold uppercase">${STRATEGY}</span>
    </div>
    <div class="flex-1 overflow-y-auto p-4">
      <p id="cart-empty" class="text-gray-500 text-center mt-10">Your cart is empty.</p>
      <div id="cart-items" class="space-y-4"></div>
    </div>
    <div class="p-4 border-t bg-gray-50 space-y-4">
      <div id="promo" hidden aria-live="polite" class="bg-white p-3 rounded border border-gray-200">
        <div id="promo-applied" hidden class="flex justify-between items-center">
          <span class="text-green-700 font-medium">Code <span id="promo-code"></span> applied!</span>
          <button id="promo-remove" class="text-red-600 text-xs underline">Remove</button>
        </div>
        <div id="promo-form" class="flex gap-2">
          <input id="promo-input" placeholder="Promo Code" class="flex-1 border rounded px-2 py-1 text-sm" />
          <button id="promo-apply" class="bg-gray-800 text-white px-3 py-1 rounded text-sm disabled:opacity-50">Apply</button>
        </div>
        <p id="promo-invalid" hidden class="text-red-600 text-xs mt-1">Invalid code</p>
      </div>
      <div>
        <div class="flex justify-between items-center mb-1">
          <span class="text-gray-600">Subtotal:</span>
          <span id="subtotal" class="font-medium">$0.00</span>
        </div>
        <div id="discount-row" hidden class="flex justify-between items-center mb-1 text-green-700">
          <span>Discount:</span>
          <span id="discount"></span>
        </div>
        <div class="flex justify-between items-center mt-2 pt-2 border-t">
          <span class="font-bold text-lg">Total:</span>
          <span id="total" class="font-bold text-xl text-green-700">$0.00</span>
        </div>
      </div>
      <button class="w-full bg-green-700 text-white py-3 rounded-lg font-bold hover:bg-green-800">Checkout</button>
    </div>
  </div>
  <div id="backdrop" hidden class="fixed inset-0 bg-black/50 z-40 transition-opacity duration-300"></div>
</div>`;

const main = $("#main");
const drawer = $("#drawer");
const backdrop = $("#backdrop");
const badge = $("#badge");
const itemsEl = $("#cart-items");
const promoInput = $<HTMLInputElement>("#promo-input");
const promoApply = $<HTMLButtonElement>("#promo-apply");

// ------------------------------------------------------------ cart views

let release: (() => void) | undefined;

/** While the cart is open: focus is inside it, the page behind is inert, Escape closes it. */
function holdFocus() {
  const opener = document.activeElement as HTMLElement | null;
  const behind = drawer.parentElement!.querySelectorAll<HTMLElement>(":scope > header, :scope > main");
  behind.forEach((el) => (el.inert = true));
  // The drawer is still sliding in: do not scroll to it.
  $("#close-cart").focus({ preventScroll: true });
  const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
  document.addEventListener("keydown", onKey);
  return () => {
    document.removeEventListener("keydown", onKey);
    behind.forEach((el) => (el.inert = false));
    opener?.focus({ preventScroll: true });
  };
}

function setOpen(open: boolean) {
  drawer.classList.toggle("translate-x-0", open);
  drawer.classList.toggle("translate-x-full", !open);
  drawer.inert = !open;
  backdrop.hidden = !open;
  release?.();
  release = open ? holdFocus() : undefined;
}

/** Only writes when the value differs, so an unchanged node costs no mutation. */
function setText(el: Element, text: string) {
  if (el.textContent !== text) el.textContent = text;
}

interface Row {
  el: HTMLElement;
  qty: HTMLElement;
  line: HTMLElement;
}
const rows = new Map<string, Row>();

function renderItems() {
  const n = store.count();
  setText(badge, n ? String(n) : "");
  badge.hidden = n === 0;

  const seen = new Set<string>();
  for (const { product: p, quantity } of store.cart.items) {
    seen.add(p.id);
    let row = rows.get(p.id);
    if (!row) {
      const el = document.createElement("div");
      el.className = "flex justify-between items-center border-b pb-2";
      el.innerHTML = `
        <div>
          <p class="font-medium">${esc(p.name)}</p>
          <p class="text-sm text-gray-500">$${esc(p.price)} x <span></span></p>
        </div>
        <div class="flex items-center gap-3">
          <span class="font-bold"></span>
          <button class="text-gray-500 hover:text-red-600" aria-label="Remove ${esc(p.name)}">×</button>
        </div>`;
      el.querySelector("button")!.addEventListener("click", () => store.remove(p.id));
      row = { el, qty: el.querySelector("p span")!, line: el.querySelector(".font-bold")! };
      rows.set(p.id, row);
      itemsEl.append(el);
    }
    setText(row.qty, String(quantity));
    setText(row.line, `$${money(p.price * quantity)}`);
  }
  for (const [id, row] of rows) {
    if (!seen.has(id)) {
      row.el.remove();
      rows.delete(id);
    }
  }

  const empty = store.cart.items.length === 0;
  $("#cart-empty").hidden = !empty;
  $("#promo").hidden = empty;
  renderTotals();
}

function renderTotals() {
  const sub = store.subtotal();
  setText($("#subtotal"), `$${money(sub)}`);
  setText($("#discount"), `-$${money(store.cart.discount)}`);
  $("#discount-row").hidden = !(store.cart.discount > 0);
  setText($("#total"), `$${money(Math.max(sub - store.cart.discount, 0))}`);
}

function renderTimer() {
  const s = store.cart.secondsRemaining;
  $("#timer").hidden = s === null;
  if (s !== null) setText($("#timer-text"), `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);
}

function renderPromo() {
  const { promoCode, promoStatus } = store.cart;
  $("#promo-applied").hidden = !promoCode;
  $("#promo-form").hidden = !!promoCode;
  setText($("#promo-code"), promoCode ?? "");
  $("#promo-invalid").hidden = promoStatus !== "invalid";
  promoApply.disabled = promoStatus === "validating";
  setText(promoApply, promoStatus === "validating" ? "..." : "Apply");
  renderTotals();
}

store.subscribe((change) => {
  if (change === "items") renderItems();
  else if (change === "timer") renderTimer();
  else renderPromo();
});

$("#open-cart").addEventListener("click", () => setOpen(true));
$("#close-cart").addEventListener("click", () => setOpen(false));
backdrop.addEventListener("click", () => setOpen(false));
promoApply.addEventListener("click", () => void store.applyPromo(promoInput.value));
$("#promo-remove").addEventListener("click", () => {
  promoInput.value = "";
  store.resetPromo();
});

renderItems();
renderTimer();
renderPromo();

// ----------------------------------------------------------------- pages

function card(p: Product): string {
  const href = `/product/${encodeURIComponent(p.id)}`;
  return `
    <div class="bg-white rounded-xl border border-gray-200 shadow-sm hover:shadow-md transition-all duration-200 overflow-hidden flex flex-col">
      <a href="${href}" data-link class="block h-48 overflow-hidden bg-gray-100 relative group">
        <img src="${esc(p.image)}" alt="${esc(p.name)}" class="w-full h-full object-cover transform group-hover:scale-105 transition-transform duration-300" />
      </a>
      <div class="p-4 flex flex-col flex-1">
        <a href="${href}" data-link class="block">
          <h3 class="font-bold text-gray-900 mb-1 hover:text-blue-600 transition-colors">${esc(p.name)}</h3>
        </a>
        <p class="text-gray-500 text-sm line-clamp-2 mb-4 flex-1">${esc(p.description)}</p>
        <div class="flex justify-between items-center pt-2 border-t border-gray-50">
          <span class="font-bold text-lg text-gray-900">$${esc(p.price)}</span>
          <button data-add="${esc(p.id)}" class="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors active:scale-95">Add</button>
        </div>
      </div>
    </div>`;
}

/** Counts navigations, so a slow response cannot overwrite a newer page. */
let visit = 0;

async function home() {
  const current = visit;
  main.innerHTML = `<div class="p-4 text-center">Loading products...</div>`;
  try {
    const all = await products();
    if (current !== visit) return;
    const list = scaleProducts(all, new URLSearchParams(location.search).get("count"));
    const byId = new Map(list.map((p) => [p.id, p]));
    main.innerHTML = `<h2 class="sr-only">Products</h2><div class="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-6">${list.map(card).join("")}</div>`;
    // One delegated listener for every Add button.
    main.lastElementChild!.addEventListener("click", (e) => {
      const id = (e.target as HTMLElement).closest<HTMLElement>("[data-add]")?.dataset.add;
      const p = id && byId.get(id);
      if (p) store.add(p);
    });
  } catch {
    if (current !== visit) return;
    main.innerHTML = `<div class="p-4 text-center text-red-600">Error loading products. Is the API running?</div>`;
  }
}

async function detail(id: string) {
  const current = visit;
  main.innerHTML = `<div class="p-8 text-center text-gray-500">Loading product details...</div>`;
  const p = await product(id).catch(() => null);
  if (current !== visit) return;
  if (!p) {
    main.innerHTML = `<div class="p-8 text-center text-red-600">Product not found</div>`;
    return;
  }
  main.innerHTML = `
    <div class="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
      <div class="p-6">
        <a href="/" data-link class="text-blue-600 hover:text-blue-800 text-sm font-medium mb-6 inline-block">← Back to Products</a>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div class="bg-gray-100 rounded-lg aspect-square overflow-hidden">
            <img src="${esc(p.image)}" alt="${esc(p.name)}" class="w-full h-full object-cover" />
          </div>
          <div class="flex flex-col">
            <h1 class="text-3xl font-black text-gray-900 mb-2">${esc(p.name)}</h1>
            <p class="text-2xl font-bold text-blue-600 mb-6">$${esc(p.price)}</p>
            <div class="prose prose-sm text-gray-600 mb-8">
              <p>${esc(p.description)}</p>
              <p>Stock: ${esc(p.stock)}</p>
            </div>
            <div class="mt-auto">
              <div class="bg-gray-50 p-4 rounded-lg border border-gray-100 mb-4">
                <p class="text-sm font-medium text-gray-500 mb-2">
                  Active Strategy: <span class="text-gray-900 font-bold uppercase">${STRATEGY}</span>
                </p>
                <p class="text-xs text-gray-500">Adding to cart updates a plain object and patches the nodes that show it.</p>
              </div>
              <button id="add-to-cart" class="w-full bg-blue-600 text-white py-3 px-6 rounded-lg font-bold text-lg hover:bg-blue-700 transition-colors active:scale-95 shadow-md hover:shadow-lg">Add to Cart</button>
            </div>
          </div>
        </div>
      </div>
    </div>`;
  $("#add-to-cart", main).addEventListener("click", () => store.add(p));
}

// ---------------------------------------------------------------- router

function route() {
  visit++;
  const m = location.pathname.match(/^\/product\/([^/]+)$/);
  if (m) void detail(decodeURIComponent(m[1]));
  else void home();
  scrollTo(0, 0);
}

document.addEventListener("click", (e) => {
  const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a[data-link]");
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  if (a.pathname + a.search !== location.pathname + location.search) {
    history.pushState(null, "", a.pathname + a.search);
    route();
  }
});
addEventListener("popstate", route);
route();
