/*! © 2026 slashwhat. MIT License. */
// Share is the same explicit action in Planner and the native console.
// Opening a fragment never mutates the working plan without a second click.
import { readMagicLink } from '../core/magic-link.js';
import { Subnet } from '../core/subnet.js';

// Saved nodes are breadth-first, so a large reserve can precede lower-address
// leaves. Sort a detached list per section and keep IPv6 precision intact.
function previewSection(tree) {
  const rows = tree.nodes.filter(node => !node.children).map(node => {
    const subnet = Subnet.parse(node.cidr);
    const address = subnet.isIPv4 ? subnet.network.toNumber() : subnet.network.toBigInt();
    return { address, text: '  ' + node.cidr + ' ' + node.label };
  });
  rows.sort((a, b) => a.address < b.address ? -1 : a.address > b.address ? 1 : 0);
  const heading = tree.rootCIDR + (tree.name ? ' — ' + tree.name : '');
  return [heading, ...rows.map(row => row.text)].join('\n');
}

// Bind reviews to one navigation and revision. A slow gzip stream must not
// supersede a newer link, a dismissal or an edit in the existing tab.
export function initPlanLinks(api) {
  const el = id => document.getElementById(id);
  const dialog = el('plan-link');
  if (!dialog) return;
  const url = el('share-url'), message = el('link-message'), detail = el('link-detail');
  const action = el('link-action'), cancel = el('link-dismiss');
  let ticket = 0;

  // Clear prior contents, including sensitive URLs, whenever a new dialog starts.
  function show(title, body, label, callback) {
    el('link-title').textContent = title;
    message.textContent = body;
    url.hidden = detail.hidden = true;
    url.value = detail.textContent = '';
    cancel.textContent = label === 'Load plan' ? 'Cancel' : 'Close';
    action.hidden = !label;
    action.textContent = label || '';
    action.onclick = callback || null;
    if (!dialog.open) dialog.showModal();
    cancel.focus();
  }

  // Dismissing a review must release both the candidate and the copied text.
  function dismiss() {
    ticket++;
    dialog.close();
    action.onclick = null;
    detail.textContent = url.value = '';
  }
  cancel.addEventListener('click', dismiss);
  dialog.addEventListener('cancel', dismiss);

  // Copy requires a separate user gesture. Keep manual selection available
  // to clients without clipboard permission or a secure clipboard context.
  el('share-btn').addEventListener('click', async () => {
    const id = ++ticket;
    const result = await api.createLink();
    if (id !== ticket) return;
    if (!result.success) return show('Cannot share plan', result.error.message);
    const notice = 'Anyone with this link can read the entire saved plan, including hidden notes. ' +
      'This snapshot will not update when you edit the plan.' + (result.warning ? ' ' + result.warning : '');
    show('Share plan', notice, 'Copy link', async () => {
      try {
        await navigator.clipboard.writeText(result.url);
        if (id === ticket) message.textContent = 'Link copied. ' + notice;
      } catch {
        if (id !== ticket) return;
        url.focus();
        url.select();
        message.textContent = 'Link selected. Copy it manually. ' + notice;
      }
    });
    url.value = result.url;
    url.hidden = false;
  });

  // Drop the payload from the address bar before decoding. Other fragments
  // belong to ordinary navigation and must continue to work.
  async function receive() {
    const hash = location.hash;
    if (!/^#p\d+=/.test(hash)) return;
    history.replaceState(history.state, '', location.pathname + location.search);
    if (dialog.open) dismiss();
    const id = ++ticket;
    const expectedRevision = api.revision;
    let plan;
    try {
      plan = await readMagicLink(hash);
    } catch (error) {
      if (id === ticket) show('Cannot open plan', error.code === 'UNSUPPORTED' ? error.message :
        'Invalid, incomplete or unsupported link. Ask for a new link or the saved JSON file.');
      return;
    }
    if (id !== ticket) return;
    const count = plan.trees.reduce((sum,t) => sum + t.nodes.filter(n => !n.children).length,0);
    const sections = plan.trees.length;
    show('Review shared plan', sections + (sections === 1 ? ' section' : ' sections') +
      ' · ' + count + (count === 1 ? ' subnet. ' : ' subnets. ') +
      'Loading replaces the current plan and its display settings. You can undo this change.',
    'Load plan', () => {
      const result = api.loadConfig(plan, {expectedRevision});
      if (!result.success) return show('Cannot load plan', result.error.message);
      dismiss();
    });
    detail.textContent = plan.trees.map(previewSection).join('\n');
    detail.hidden = false;
  }
  window.addEventListener('hashchange', receive);
  receive();
}
