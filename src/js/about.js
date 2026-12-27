/*! © 2026 slashwhat. MIT License. */
// about.js — About-only source viewer behavior.
// Shared tabs, theme, and ambient setup load through page-shell.js.
import { loadModuleSource } from './ui/source-loader.js';

// Code viewer modal — clicking a module box fetches the source file
// and shows it in a scrollable overlay. Tries the dev path first
// (bare /js/), then falls back to the prod path (/source/js/).
(function initCodeViewer() {
  let overlay = null;
  let lastFocused = null;  // Return focus here when the modal closes.
  let requestId = 0;
  // Cards must be focusable for keyboard activation and meaningful dialog focus return.
  for (const card of document.querySelectorAll('.module[data-path]')) {
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
  }

  // Build the modal DOM once and cache it; re-use on subsequent opens.
  function getOrCreateModal() {
    if (overlay) return overlay;

    const closeBtn = document.createElement('button');
    closeBtn.className = 'code-modal-close';
    closeBtn.setAttribute('aria-label', 'Close source viewer');
    closeBtn.textContent = '\u00D7';

    // id so aria-labelledby can point at it from the dialog element.
    const titleEl = document.createElement('h3');
    titleEl.className = 'code-modal-title';
    titleEl.id = 'code-modal-label';

    const header = document.createElement('div');
    header.className = 'code-modal-header';
    header.append(titleEl, closeBtn);

    const codeEl = document.createElement('code');
    const pre = document.createElement('pre');
    pre.append(codeEl);

    const body = document.createElement('div');
    body.className = 'code-modal-body';
    body.append(pre);

    const modal = document.createElement('div');
    modal.className = 'code-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'code-modal-label');
    modal.append(header, body);

    overlay = document.createElement('div');
    overlay.className = 'code-modal-overlay';
    overlay.append(modal);
    document.body.append(overlay);

    closeBtn.addEventListener('click', closeModal);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(); });
    return overlay;
  }

  // Closing invalidates pending responses as well as restoring the triggering card.
  function closeModal() {
    requestId++;
    if (!overlay) return;
    overlay.classList.remove('active');
    // Return focus to the module card that opened the modal so keyboard
    // users don't land in an unexpected place after closing.
    if (lastFocused) { lastFocused.focus(); lastFocused = null; }
  }

  // Build a human-readable label from a module card element.
  // The card structure is: <strong>filename.js</strong> one-line description.
  // Result: "filename.js — one-line description"
  function moduleLabel(mod) {
    const name = mod.querySelector('strong')?.textContent || '';
    const rest = mod.textContent.slice(name.length).trim();
    return rest ? `${name} \u2014 ${rest}` : name;
  }

  // A newer selection owns the title and body, regardless of response completion order.
  async function showCode(path, label, triggerEl) {
    // Only allow paths under core/, views/, or ui/ to prevent directory traversal.
    if (!/^(core|views|ui)\/[\w.-]+\.js$/.test(path)) return;

    lastFocused = triggerEl;
    const currentRequest = ++requestId;

    const modal = getOrCreateModal();
    modal.querySelector('#code-modal-label').textContent = label;
    const codeEl = modal.querySelector('.code-modal-body code');
    codeEl.textContent = 'Loading\u2026';
    modal.classList.add('active');

    // Move focus into the modal so screen readers enter the dialog context.
    modal.querySelector('.code-modal-close').focus();

    let text;
    try {
      text = await loadModuleSource(path);
    } catch (error) {
      text = error.message;
    }
    if (currentRequest === requestId) codeEl.textContent = text;
  }

  document.addEventListener('click', (e) => {
    const mod = e.target.closest('.module[data-path]');
    if (mod) showCode(mod.dataset.path, moduleLabel(mod), mod);
  });

  document.addEventListener('keydown', (e) => {
    // The source viewer has one control; keep Tab inside its modal boundary.
    if (e.key === 'Tab' && overlay?.classList.contains('active')) {
      e.preventDefault();
      overlay.querySelector('.code-modal-close').focus();
    }
    if (e.key === 'Escape') closeModal();
    const card = e.target.closest('.module[data-path]');
    if (card && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      showCode(card.dataset.path, moduleLabel(card), card);
    }
  });
})();
