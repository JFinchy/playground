import 'virtual:uno.css'
import { render } from 'solid-js/web';
import { Router } from '@solidjs/router';
import { PlaygroundProvider } from './context/PlaygroundContext';
import App from './App';

const root = document.getElementById('root');

if (root instanceof HTMLElement) {
  render(() => (
    <Router>
      <PlaygroundProvider>
        <App />
      </PlaygroundProvider>
    </Router>
  ), root);
}
