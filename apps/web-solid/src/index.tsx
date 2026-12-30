import 'virtual:uno.css'
import { render } from 'solid-js/web';
import { Router } from '@solidjs/router';
import { PlaygroundProvider } from './context/PlaygroundContext';
import App from './App';
import { initPerformanceTracker } from '@techstore/types';
import { initDevtools } from '@techstore/devtools';
import { initWebMcp } from '@techstore/webmcp/lazy';

initPerformanceTracker('solid')
initDevtools('solid')
void initWebMcp()

const root = document.getElementById('root');

if (root instanceof HTMLElement) {
  render(() => (
    // Router only reads `children` to extract route definitions — it doesn't
    // render them as a live tree, so a provider wrapped around <App/> here
    // never actually wraps the rendered routes. It has to go through `root`.
    <Router root={PlaygroundProvider}>
      <App />
    </Router>
  ), root);
}
