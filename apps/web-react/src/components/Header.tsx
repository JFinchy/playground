import { Link } from "@tanstack/react-router";
import { usePlayground } from "../context/PlaygroundContext";
import { STRATEGIES, connected, strategyName, switchStrategy, useCount, type StrategyName } from "../cart";
import type { ApiStrategy } from "../lib/api";
import { useEffect, useRef, type RefObject } from "react";

interface HeaderProps {
  onOpenCart: () => void;
  internalsOpen: boolean;
  onToggleInternals: () => void;
}

/**
 * The only part of the header that reads the cart. It flashes the header and
 * bumps "Renders:" on every render: once per change to the count under a
 * selective store, every timer tick under Context.
 */
const CartBadge = connected(function CartBadge({
  header,
  counter,
}: {
  header: RefObject<HTMLElement | null>;
  counter: RefObject<HTMLSpanElement | null>;
}) {
  const count = useCount();
  const renders = useRef(0);

  // Counted per commit in an effect (no deps, so it runs after every render) and
  // written straight to the DOM, so showing the count never causes a render.
  useEffect(() => {
    renders.current++;
    if (counter.current) counter.current.textContent = String(renders.current);
    header.current?.classList.add("bg-yellow-200");
    setTimeout(() => header.current?.classList.remove("bg-yellow-200"), 300);
  });

  if (count === 0) return null;
  return (
    <span id="cart-count" className="absolute -top-2 -right-2 bg-red-600 text-white text-[10px] font-bold h-5 w-5 flex items-center justify-center rounded-full shadow-sm border-2 border-white">
      {count}
    </span>
  );
});

export function Header({ onOpenCart, internalsOpen, onToggleInternals }: HeaderProps) {
  const { apiStrategy, setApiStrategy } = usePlayground();
  const renderCountEl = useRef<HTMLSpanElement>(null);
  const flashRef = useRef<HTMLElement>(null);

  return (
    <header className="bg-white border-b sticky top-0 z-10 transition-colors duration-300" ref={flashRef}>
      <div className="container mx-auto px-4 h-16 flex justify-between items-center">
        <div className="flex items-center gap-8">
          <h1 className="text-xl font-black tracking-tight text-blue-600">
            TechStore <span className="font-light text-gray-500">Playground</span>
          </h1>
          
          <nav className="hidden md:flex gap-4">
            <Link to="/" className="text-sm font-medium text-gray-600 hover:text-blue-600">
              Shop
            </Link>
            <Link to="/lab/concurrent" className="text-sm font-medium text-gray-600 hover:text-blue-600">
              The Lab
            </Link>
            <Link to="/performance-dashboard" className="text-sm font-medium text-gray-600 hover:text-blue-600">
              Dashboard
            </Link>
          </nav>
        </div>

        <div className="flex items-center gap-4">
          {/* Controls */}
          <div className="flex items-center gap-2 text-xs">
            <div className="flex items-center gap-1 bg-purple-50 text-purple-900 p-1 rounded border border-purple-100">
              <span className="font-bold px-1">API</span>
              <select 
                aria-label="API"
                value={apiStrategy} 
                onChange={(e) => setApiStrategy(e.target.value as ApiStrategy)}
                className="bg-transparent border-none focus:ring-0 text-purple-900 font-medium cursor-pointer"
              >
                <option value="REST">REST</option>
                <option value="TRPC">tRPC</option>
                <option value="GRAPHQL">GraphQL</option>
              </select>
            </div>

            <div className="flex items-center gap-1 bg-blue-50 text-blue-900 p-1 rounded border border-blue-100">
              <span className="font-bold px-1">STATE</span>
              <select
                aria-label="Cart store"
                value={strategyName}
                onChange={(e) => switchStrategy(e.target.value as StrategyName)}
                className="bg-transparent border-none focus:ring-0 text-blue-900 font-medium cursor-pointer"
              >
                {Object.entries(STRATEGIES).map(([name, label]) => (
                  <option key={name} value={name}>{label}</option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleInternals}
            aria-expanded={internalsOpen}
            aria-controls="internals"
            className="text-xs font-medium text-gray-500 hover:text-blue-600 border border-gray-200 rounded px-2 py-1"
          >
            Under the hood
          </button>

          {/* Cart Trigger */}
          <button 
            onClick={onOpenCart}
            id="open-cart"
            aria-label="Open cart"
            aria-labelledby="open-cart cart-count"
            className="relative p-2 text-gray-600 hover:text-blue-600 transition-colors group"
          >
            <div className="relative">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" />
              </svg>
              <CartBadge header={flashRef} counter={renderCountEl} />
            </div>
          </button>
          
          <div className="text-[10px] text-gray-500 font-mono w-12 text-right">
             Renders: <span ref={renderCountEl}>0</span>
          </div>
        </div>
      </div>
    </header>
  );
}
