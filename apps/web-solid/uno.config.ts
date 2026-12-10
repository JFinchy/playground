import { defineConfig, presetWind4 } from "unocss";

/**
 * Tailwind 4 semantics, so the storefront renders like web-react and web-next
 * (Tailwind 4.3): the Tailwind 4 palette (`blue-600` is rgb(21,93,252), not
 * Tailwind 3's rgb(37,99,235)), Tailwind 4 shadow scale, and Tailwind's
 * preflight reset (without it `border` draws nothing and `h3` keeps the
 * browser's 1.17em). Checked by `pnpm parity`.
 */
export default defineConfig({
  presets: [
    presetWind4({
      preflights: { reset: true },
    }),
  ],
  theme: {
    font: {
      // Tailwind 4.3's default `font-sans` stack.
      sans: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', 'Noto Sans', Arial, sans-serif, 'Apple Color Emoji', 'Segoe UI Emoji', 'Segoe UI Symbol', 'Noto Color Emoji'",
    },
  },
});
