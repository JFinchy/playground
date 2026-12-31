'use client';

import { useCartDrawer, useCartStore } from "@/lib/store";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { useIsClient } from "@/lib/use-is-client";

export function Header() {
  const mounted = useIsClient();
  // Subscribe to state parts
  // We subscribe to `items` so the count updates.
  // We subscribe to `secondsRemaining` so the effect runs.
  // This means Header re-renders on EVERY timer tick?
  // YES. This mimics the "bad" behavior in the React Context example, 
  // highlighting the issue in Next.js Client Components too if not careful.
  // Ideally, `Timer` logic should be in a separate component.
  // But for "The Gauntlet", showing the flash is key.
  
  // Wait, if I want to mimic React Context "bad" behavior, I should subscribe to everything.
  // But Zustand allows selectors.
  // If I do: `const state = useCartStore();` -> I subscribe to everything.
  // If I do: `const items = useCartStore(s => s.items);` -> I subscribe to items.
  
  // In React Context example, `useCartContext` returns the whole value.
  // In Zustand example, we use selectors.
  
  // Let's implement the "Good" Zustand behavior here (selectors).
  // But wait, if I put the `useEffect` for timer inside `Header`, I MUST subscribe to `secondsRemaining`.
  // So `Header` WILL re-render every second.
  // This is actually bad practice. The timer logic should be in a `TimerController` component.
  // However, for this demo, let's keep it here to show the re-renders.
  // OR, if I want to show "Good" behavior, I should extract the timer logic.
  
  // Let's stick to showing re-renders for now as it makes the "Flash" more visible.
  
  const items = useCartStore((state) => state.items);
  const secondsRemaining = useCartStore((state) => state.secondsRemaining);
  const tickTimer = useCartStore((state) => state.tickTimer);
  const openCart = useCartDrawer((state) => state.setOpen);
  
  const count = items.reduce((acc, item) => acc + item.quantity, 0);
  const renderCountRef = useRef(0);
  const renderCountEl = useRef<HTMLSpanElement>(null);
  const flashRef = useRef<HTMLElement>(null);

  // Global Timer Effect
  useEffect(() => {
    if (mounted && secondsRemaining !== null) {
      const interval = setInterval(() => {
        tickTimer();
      }, 1000);
      return () => clearInterval(interval);
    }
  }, [mounted, secondsRemaining, tickTimer]);

  // Visual Flash + render counter. Counted per commit in an effect (no deps, so it
  // runs after every render) and written straight to the DOM, so reading the count
  // never causes the extra render it would be measuring.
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
    <header 
      ref={flashRef}
      className="bg-white border-b sticky top-0 z-10 transition-colors duration-300"
    >
      <div className="container mx-auto px-4 h-16 flex justify-between items-center">
        <div className="flex items-center gap-8">
          <h1 className="text-xl font-black tracking-tight text-blue-600">
            TechStore <span className="font-light text-gray-500">Next.js</span>
          </h1>
          <nav className="hidden md:flex gap-4">
            <Link href="/" className="text-sm font-medium text-gray-600 hover:text-blue-600">Shop</Link>
          </nav>
        </div>

        <div className="flex items-center gap-6">
          <div className="flex items-center gap-4">
             <div className="text-[10px] text-gray-500 font-mono">
               Renders: <span ref={renderCountEl}>0</span>
             </div>
             
             <button
               type="button"
               onClick={() => openCart(true)}
               id="open-cart"
               aria-label="Open cart"
               aria-labelledby="open-cart cart-count"
               className="relative p-2 text-gray-600 hover:text-blue-600 transition-colors group"
             >
                <div className="relative">
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" />
                  </svg>
                  {mounted && count > 0 && (
                    <span id="cart-count" className="absolute -top-2 -right-2 bg-red-600 text-white text-[10px] font-bold h-5 w-5 flex items-center justify-center rounded-full shadow-sm border-2 border-white">
                      {count}
                    </span>
                  )}
                </div>
             </button>
          </div>
        </div>
      </div>
    </header>
  );
}
