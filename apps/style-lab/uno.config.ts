import { defineConfig, presetWind4 } from "unocss";

export default defineConfig({
  // The same class list Tailwind scans, picked up as Vite transforms it. (A
  // `filesystem` glob for it matched nothing and built an empty stylesheet.)
  // No preflight: engines/reset.css is shared.
  content: { pipeline: { include: [/utility-classes\.ts/] } },
  presets: [presetWind4({ preflights: { reset: false } })],
});
