/*! © 2026 slashwhat. MIT License. */
// main.js — Application entry point.
// Boots all subsystems in dependency order: theme first (so initial paint
// uses the right colors), then toast (so errors during init can display),
// then the splitter view itself.

import { initPlanLinks } from './views/plan-links.js';
import { initConsole } from './ai/console.js';
import { initTheme } from './ui/theme.js';
import { initToast } from './ui/toast.js';
import { initSplitterView } from './views/splitter-view.js';

// Initialize all subsystems in dependency order.
function boot() {
  if (Object.hasOwn(window, 'slashwhat')) return;
  // Static directory hosts may append a slash. Normalize before theme images,
  // example downloads or navigation links resolve relative to the document.
  if (['/ai/', '/ai/index.html'].includes(location.pathname)) {
    history.replaceState(history.state, '', '/ai' + location.search + location.hash);
  }
  initTheme();
  initToast();
  const api = initSplitterView();
  Object.defineProperty(window, 'slashwhat', { value: api });
  initConsole(api);
  initPlanLinks(api);
}

// Handle both synchronous and deferred DOM readiness so the script tag
// can appear anywhere (head with defer, end of body, etc.)
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
