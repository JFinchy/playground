import { defineConfig } from 'vite';
import solidPlugin from 'vite-plugin-solid';
import UnoCSS from 'unocss/vite';

export default defineConfig({
  plugins: [
    // solid-refresh's component-level HMR has a bug where useContext() inside
    // an HMR-wrapped component intermittently throws "must be used within a
    // Provider" even though the Provider is a real ancestor (solid-refresh
    // renders a detached probe copy to diff signatures). Disabling HMR trades
    // hot-swap for a full page reload on edit, but avoids the false throw.
    solidPlugin({ hot: false }),
    UnoCSS(),
  ],
  server: {
    port: 4001,
  },
  build: {
    target: 'esnext',
  },
});
