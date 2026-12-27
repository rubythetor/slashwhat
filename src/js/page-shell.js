/*! © 2026 slashwhat. MIT License. */
// page-shell.js — Shared behavior entry point for every secondary page.

import { initTheme } from './ui/theme.js';
import { initTabs, initAmbient } from './ui/page-utils.js';

// Use one boot path so guides share a cached bundle and identical UI behavior.
initTabs();
initTheme();
initAmbient();
