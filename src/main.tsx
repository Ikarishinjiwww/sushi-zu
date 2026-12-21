/**
 * すしーず ポスター工房 — 入口。画面は src/app/App.tsx。
 */
import { render } from 'preact';
import { App } from './app/App.tsx';
import { ErrorBoundary, installGlobalGuards } from './app/ErrorBoundary.tsx';
import { UiRoot } from './ui/index.ts';
import './app/global.css';

installGlobalGuards();

const root = document.getElementById('app');
if (root) {
  root.textContent = '';
  render(
    <UiRoot class="app-root">
      <ErrorBoundary where="app">
        <App />
      </ErrorBoundary>
    </UiRoot>,
    root,
  );
}
