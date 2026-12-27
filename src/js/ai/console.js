/*! © 2026 slashwhat. MIT License. */
// The console is a JSON client. It never executes text or loads an AI provider.
export function initConsole(api) {
  const el = key => document.getElementById('ai-' + key);
  const link = el('link');
  if (!link) return;
  const input = el('input'), output = el('output'), apply = el('apply');
  const panel = el('panel'), status = el('status');
  const splitter = document.getElementById('splitter');
  const skip = document.querySelector('.skip-link');
  const overlap = el('allow-overlap'), details = el('details');
  // Reuse the actual controls, including their file-picker handlers. Keep their
  // original positions so browser history restores the planner header and footer.
  const controls = el('controls'), resources = el('resources');
  const shared = [
    [link, resources],
    [document.querySelector('.config-buttons'), controls],
    [document.querySelector('.load-example-link'), controls],
  ].filter(([node, target]) => node && target)
    .map(([node, target]) => ({ node, target, parent: node.parentNode, next: node.nextSibling }));
  let pending = null;

  // Every approval is specific to both the input text and the live revision.
  function invalidate() {
    api.discardProposal();
    details.disabled = true;
    if (pending) status.textContent = 'Commands or plan changed. Preview again.';
    pending = null;
    apply.disabled = true;
  }

  // A read-only text field keeps plan metadata inert and easy to copy.
  function show(data, message, keep = false) {
    if (!keep) invalidate();
    output.value = JSON.stringify(data);
    output.scrollTop = 0;
    status.textContent = data.error?.message || message;
  }

  // Keep both views mounted. Browser navigation must never reload the forest,
  // lose a pending local save or add an entry to the planner's undo stack.
  function renderRoute() {
    invalidate();
    overlap.checked = false;
    const active = location.pathname === '/ai';
    for (const { node, target, parent, next } of shared) {
      if (active) target.appendChild(node);
      else parent.insertBefore(node, next);
    }
    panel.hidden = !active;
    splitter.hidden = active;
    document.body.classList.toggle('ai-mode', active);
    document.title = active ? 'SlashWhat — AI agent interface' : 'slashwhat — Free Visual Subnet Calculator & CIDR Planner';
    link.href = active ? '/' : '/ai';
    link.textContent = active ? 'Planner' : 'AI';
    link.ariaLabel = active ? 'Planner' : 'Open AI agent console';
    link.title = active ? 'Return to Planner' : 'Open AI agent console';
    if (skip) {
      skip.href = active ? '#ai-panel' : '#splitter-table-container';
      skip.textContent = active ? 'Skip to console' : 'Skip to table';
    }
    if (active) {
      const state = api.inspect();
      // Avoid sending the full set of empty summary fields on an empty tab.
      show(state.summary.leaves ? state : { revision: api.revision, summary: { leaves: 0 } }, 'Ready');
    } else output.value = '';
  }

  // Leave modified clicks to the browser so opening a new tab remains possible.
  link.addEventListener('click', event => {
    if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    history.pushState(null, '', panel.hidden ? '/ai' : '/');
    renderRoute();
    window.scrollTo(0, 0);
    if (!panel.hidden) panel.focus({ preventScroll: true });
  });
  // Fragment navigation within the console must not discard a reviewed preview.
  window.addEventListener('popstate', () => {
    if ((location.pathname === '/ai') === panel.hidden) renderRoute();
  });
  renderRoute();
  // A new request cannot inherit permission from a previous overlap review.
  function edited() {
    overlap.checked = false;
    invalidate();
  }
  input.addEventListener('input', edited);
  overlap.addEventListener('change', invalidate);
  el('clear').addEventListener('click', () => {
    input.value = '';
    edited();
    input.focus();
  });
  el('replace').addEventListener('click', () => {
    input.focus();
    input.select();
  });
  el('copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(output.value);
      status.textContent = 'Result copied.';
    } catch {
      output.focus();
      output.select();
      status.textContent = 'Result selected. Use your browser’s Copy command.';
    }
  });

  // Rows are rebuilt before notification. Clear the previous handoff on any edit.
  api.subscribe(({handoff} = {}) => {
    const note = el('review');
    note.hidden = !handoff;
    const ids = new Set(handoff?.ids);
    // Ordinary scoped edits only need to clear previously highlighted rows.
    for (const row of splitter.querySelectorAll(handoff ? 'tr[data-leaf-id]' : 'tr.ai-changed')) {
      row.classList.toggle('ai-changed', ids.has(Number(row.dataset.leafId)));
    }
    if (handoff) {
      note.textContent = 'Applied · ' + handoff.summary.changedLeaves + ' leaf changes · ' +
        handoff.warnings + ' warnings. ' + (handoff.first ?? '');
    }
    overlap.checked = false;
    if (panel.hidden) return;
    const stale = Boolean(pending);
    show(api.inspect(), 'Current subnets · revision ' + api.revision);
    if (stale) status.textContent = 'Plan changed. Preview again.';
  });

  el('preview').addEventListener('click', () => {
    invalidate();
    const allowOverlap = overlap.checked;
    overlap.checked = false;
    let command;
    try { command = JSON.parse(input.value); }
    catch {
      show({ success:false, error:{code:'JSON', message:'Enter valid JSON.'} });
      return;
    }
    const result = api.propose(command, {allowOverlap});
    show(result, result.wouldChange
      ? 'Preview (no changes made) · ' + result.warningCount + ' warnings. Review before applying.'
      : 'No changes.', true);
    if (result.success && result.wouldChange) {
      pending = {text:input.value, id:result.proposalId, expectedRevision:result.revision};
      apply.disabled = details.disabled = false;
    }
  });

  details.addEventListener('click', () => {
    const result = api.details(pending?.id);
    show(result, 'Full preview (no changes made).', !result.error);
  });
  apply.addEventListener('click', () => {
    if (!pending || pending.text !== input.value) return invalidate();
    const {id, expectedRevision} = pending;
    show(api.apply(id, {expectedRevision}), 'Applied to this tab.');
  });

  for (const [id, method] of Object.entries({
    inspect:'inspect', plan: 'getPlan', subnets: 'getSubnets', overlaps: 'getOverlaps', help: 'help', undo: 'undo', redo: 'redo',
  })) {
    el(id).addEventListener('click', () => show(api[method](), method + ' · revision ' + api.revision));
  }
}
