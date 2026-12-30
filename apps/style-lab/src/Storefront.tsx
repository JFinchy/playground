/**
 * The one storefront every engine styles. It asks `c` for each class name while
 * rendering and never looks at what comes back, so the DOM is identical under
 * every engine and the styling is the only difference.
 */
import { scaleProducts, type Product } from "@techstore/types";
import { useEffect, useMemo, useState, type MouseEvent } from "react";
import type { ClassMap } from "./spec";

const API = "http://localhost:3001";

interface Line {
  product: Product;
  quantity: number;
}

type Navigate = (path: string) => (event: MouseEvent) => void;

function ProductCard({ c, product, onAdd, navigate }: {
  c: ClassMap;
  product: Product;
  onAdd: (p: Product) => void;
  navigate: Navigate;
}) {
  const href = `/product/${product.id}`;
  return (
    <div className={c.card}>
      <a href={href} onClick={navigate(href)} className={c.imageLink}>
        <img src={product.image} alt={product.name} className={c.image} />
      </a>
      <div className={c.cardBody}>
        <a href={href} onClick={navigate(href)} className={c.titleLink}>
          <h3 className={c.title}>{product.name}</h3>
        </a>
        <p className={c.description}>{product.description}</p>
        <div className={c.cardFooter}>
          <span className={c.price}>${product.price}</span>
          <button onClick={() => onAdd(product)} className={c.addButton}>Add</button>
        </div>
      </div>
    </div>
  );
}

function ProductPage({ c, product, onAdd, navigate }: {
  c: ClassMap;
  product: Product | undefined;
  onAdd: (p: Product) => void;
  navigate: Navigate;
}) {
  if (!product) return <p className={c.empty}>Product not found</p>;
  return (
    <div className={c.detail}>
      <div className={c.detailInner}>
        <a href="/" onClick={navigate("/")} className={c.back}>← Back to Products</a>
        <div className={c.detailGrid}>
          <div className={c.detailImageBox}>
            <img src={product.image} alt={product.name} className={c.detailImage} />
          </div>
          <div className={c.detailCol}>
            <h1 className={c.detailName}>{product.name}</h1>
            <p className={c.detailPrice}>${product.price}</p>
            <div className={c.detailText}>
              <p>{product.description}</p>
              <p>Stock: {product.stock}</p>
            </div>
            <button onClick={() => onAdd(product)} className={c.detailButton}>Add to Cart</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function CartDrawer({ c, lines, open, onClose }: { c: ClassMap; lines: Line[]; open: boolean; onClose: () => void }) {
  const total = lines.reduce((sum, l) => sum + l.product.price * l.quantity, 0);
  return (
    <>
      <div className={`${c.drawer} ${open ? c.drawerOpen : c.drawerClosed}`}>
        <div className={c.drawerHeader}>
          <h2 className={c.drawerTitle}>Shopping Cart</h2>
          <button onClick={onClose} className={c.drawerClose}>Close</button>
        </div>
        <div className={c.drawerBody}>
          {lines.length === 0 ? (
            <p className={c.empty}>Your cart is empty.</p>
          ) : (
            <div className={c.lines}>
              {lines.map(({ product, quantity }) => (
                <div key={product.id} className={c.line}>
                  <div>
                    <p className={c.lineName}>{product.name}</p>
                    <p className={c.lineMeta}>${product.price} x {quantity}</p>
                  </div>
                  <div className={c.lineTotal}>${(product.price * quantity).toFixed(2)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className={c.drawerFooter}>
          <div className={c.totalRow}>
            <span className={c.totalLabel}>Total:</span>
            <span className={c.totalValue}>${total.toFixed(2)}</span>
          </div>
          <button className={c.checkout}>Checkout</button>
        </div>
      </div>
      {open && <div className={c.overlay} onClick={onClose} />}
    </>
  );
}

export function Storefront({ c }: { c: ClassMap }) {
  const [catalogue, setCatalogue] = useState<Product[]>();
  const [failed, setFailed] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [open, setOpen] = useState(false);
  const [path, setPath] = useState(window.location.pathname);
  // Read once: client-side navigation drops the query string.
  const [count] = useState(() => new URLSearchParams(window.location.search).get("count"));
  const products = useMemo(() => scaleProducts(catalogue ?? [], count), [catalogue, count]);

  useEffect(() => {
    fetch(`${API}/products`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<Product[]>;
      })
      .then(setCatalogue)
      .catch(() => setFailed(true));
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate: Navigate = (to) => (event) => {
    event.preventDefault();
    window.history.pushState(null, "", to);
    setPath(to);
  };

  const add = (product: Product) =>
    setLines((current) =>
      current.some((l) => l.product.id === product.id)
        ? current.map((l) => (l.product.id === product.id ? { ...l, quantity: l.quantity + 1 } : l))
        : [...current, { product, quantity: 1 }],
    );

  const items = lines.reduce((n, l) => n + l.quantity, 0);
  const id = /^\/product\/([^/]+)/.exec(path)?.[1];

  return (
    <div className={c.root}>
      <header className={c.header}>
        <div className={c.headerInner}>
          <div className={c.brand}>
            <h1 className={c.logo}>
              TechStore <span className={c.logoAccent}>Style Lab</span>
            </h1>
            <nav>
              <a href="/" onClick={navigate("/")} className={c.navLink}>Shop</a>
            </nav>
          </div>
          <button onClick={() => setOpen(true)} aria-label="Open cart" className={c.cartButton}>
            <svg xmlns="http://www.w3.org/2000/svg" className={c.cartIcon} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" />
            </svg>
            {items > 0 && <span className={c.badge}>{items}</span>}
          </button>
        </div>
      </header>
      <main className={c.main}>
        {failed ? (
          <p role="alert">Error loading products. Is the API running?</p>
        ) : !catalogue ? null : id ? (
          <ProductPage c={c} product={catalogue.find((p) => p.id === id)} onAdd={add} navigate={navigate} />
        ) : (
          <div className={c.grid}>
            {products.map((product, index) => (
              <ProductCard key={`${product.id}-${index}`} c={c} product={product} onAdd={add} navigate={navigate} />
            ))}
          </div>
        )}
      </main>
      <CartDrawer c={c} lines={lines} open={open} onClose={() => setOpen(false)} />
    </div>
  );
}
