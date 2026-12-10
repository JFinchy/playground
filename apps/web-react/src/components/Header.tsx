import { Link } from "@tanstack/react-router";
import { usePlayground, Strategy } from "../context/PlaygroundContext";
import { useCartContext } from "../context/CartContext";
import { useCartStore } from "../lib/store";
import { useCartQuery } from "../lib/cart-query";
import type { ApiStrategy } from "../lib/api";
import { useEffect, useRef } from "react";

interface HeaderProps {
  onOpenCart: () => void;
  internalsOpen: boolean;
  onToggleInternals: () => void;
}

export function Header({ onOpenCart, internalsOpen, onToggleInternals }: HeaderProps) {
  const { strategy, setStrategy, apiStrategy, setApiStrategy } = usePlayground();
  const renderCountRef = useRef(0);
  const renderCountEl = useRef<HTMLSpanElement>(null);
  const flashRef = useRef<HTMLDivElement>(null);

  // Derived State: Cart Count
  let cartCount = 0;

  // 1. Context Strategy
  // We consume the WHOLE context here.
  // If ANY part of the context changes (like timer ticking), this component RE-RENDERS.
  const contextCart = useCartContext();

  // 2. Zustand Strategy
  // We select ONLY the items length.
  // This component will ONLY re-render if items.length changes.
  // Timer ticks or promo code changes will NOT trigger a re-render here.
  const zustandCount = useCartStore((state) => state.items.reduce((acc, item) => acc + item.quantity, 0));

  // 3. Query Strategy
  const { data: queryCart } = useCartQuery();


  if (strategy === "context") {
    cartCount = contextCart.items.reduce((acc, item) => acc + item.quantity, 0);
  } else if (strategy === "zustand") {
    cartCount = zustandCount;
  } else if (strategy === "query") {
    cartCount = queryCart?.items.reduce((acc, item) => acc + item.quantity, 0) || 0;
  }

  // Visual Render Flash Effect + render counter. Counted per commit in an effect
  // (no deps, so it runs after every render) and written straight to the DOM, so
  // displaying the count never causes the extra render it would be measuring.
  useEffect(() => {
    renderCountRef.current++;
    if (renderCountEl.current) {
      renderCountEl.current.textContent = String(renderCountRef.current);
    }
    if (flashRef.current) {
      flashRef.current.classList.add("bg-yellow-200");
      setTimeout(() => {
        flashRef.current?.classList.remove("bg-yellow-200");
      }, 300);
    }
  });

  return (
    <header className="bg-white border-b sticky top-0 z-10 transition-colors duration-300" ref={flashRef}>
      <div className="container mx-auto px-4 h-16 flex justify-between items-center">
        <div className="flex items-center gap-8">
          <h1 className="text-xl font-black tracking-tight text-blue-600">
            TechStore <span className="font-light text-gray-400">Playground</span>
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
                value={strategy} 
                onChange={(e) => setStrategy(e.target.value as Strategy)}
                className="bg-transparent border-none focus:ring-0 text-blue-900 font-medium cursor-pointer"
              >
                <option value="context">Context</option>
                <option value="zustand">Zustand</option>
                <option value="query">Query</option>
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
            aria-label="Open cart"
            className="relative p-2 text-gray-600 hover:text-blue-600 transition-colors group"
          >
            <div className="relative">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" />
              </svg>
              {cartCount > 0 && (
                <span className="absolute -top-2 -right-2 bg-red-500 text-white text-[10px] font-bold h-5 w-5 flex items-center justify-center rounded-full shadow-sm border-2 border-white">
                  {cartCount}
                </span>
              )}
            </div>
          </button>
          
          <div className="text-[10px] text-gray-300 font-mono w-12 text-right">
             Renders: <span ref={renderCountEl}>0</span>
          </div>
        </div>
      </div>
    </header>
  );
}
