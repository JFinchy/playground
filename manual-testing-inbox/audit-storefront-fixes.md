# Storefront cart, promo and timer fixes

Branch: `fix/audit-storefronts`
Files changed: `apps/web-{react,solid,svelte,next,leptos,phoenix,vanilla}`, `apps/style-lab`,
`e2e/scripts/behaviour.ts`

## What to verify

`pnpm behaviour --prod` drives these on a fake clock in headless Chromium. A person should
check the parts that depend on real time and real input.

## Steps

1. `pnpm dev:all`, then open web-leptos (4004), web-solid (4001) and web-svelte (4002).
2. Add a product and watch the countdown for 10 seconds.
3. Reload the page and watch it for another 10 seconds.
4. In web-leptos, add the same product twice and open the cart.
5. In web-phoenix (`cd apps/web-phoenix && mix phx.server`, 4005), paste `save10` into Promo
   Code with the mouse and press Apply.

## Pass criteria

The countdown drops about 10 seconds each time and survives the reload, the Leptos drawer
shows `x 2`, and Phoenix applies the pasted code.
