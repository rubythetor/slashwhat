/*! © 2026 slashwhat. MIT License. */
// The existing prefix opens one transient popup only through context access.
import { canSplitTo } from '../core/split-to.js';
import { createSplitToActions } from './split-to-actions.js';
import { anchorAndShow, closeHeaderMenu } from './header-menus.js';
import { showToast } from '../ui/toast.js';

// Local navigation leaves Tab and all unrelated application shortcuts native.
function navigateOptions(event, menu) {
  const options = [...menu.querySelectorAll('.split-to-option')];
  const index = options.indexOf(document.activeElement);
  const targets = { ArrowDown: (index + 1) % options.length,
    ArrowUp: (index + options.length - 1) % options.length, Home: 0, End: options.length - 1 };
  if (!(event.key in targets)) return;
  event.preventDefault();
  event.stopPropagation();
  options[targets[event.key]].focus();
}

// The explanation remains visible and reachable even for unavailable targets.
function createTarget(target, status, onSelect) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'split-to-option';
  button.dataset.targetPrefix = target;
  button.setAttribute('aria-disabled', String(!status.allowed));
  button.textContent = `/${target} — ${status.leaves.toLocaleString()} subnets`;
  if (!status.allowed) {
    const reason = document.createElement('span');
    reason.className = 'split-to-reason';
    reason.textContent = status.error;
    button.appendChild(reason);
  }
  button.addEventListener('click', event => {
    event.stopPropagation();
    if (status.allowed) onSelect();
  });
  return button;
}

// Warn about positional formulas even when users hide the VLAN column.
function sequenceHint(token) {
  const plan = token.plan;
  const owner = plan.trees.find(tree => tree.nodes.some(node => node.id === token.nodeId));
  const template = owner.vlanTemplate || plan.vlanDisplay?.template || '';
  return /\{seq\b/i.test(template)
    ? 'Each child keeps existing names/notes rules. This section uses Sequence VLANs: this split can renumber later rows.'
    : 'Each child keeps existing names/notes rules. Sequence VLANs can renumber this section.';
}

// Rerendering invalidates the origin; observers/listeners live only as long as the menu.
function watchMenu(menu, container) {
  const observer = new MutationObserver(() => closeHeaderMenu());
  observer.observe(container, { childList: true, subtree: true });
  // A focusout can occur before a pointer click with no next focused element.
  // Dismiss only after an actual outside destination receives focus; this keeps
  // the selected button alive until its click runs in browsers that do not focus it.
  const leave = event => {
    if (menu.isConnected && !menu.contains(event.target)) closeHeaderMenu();
  };
  // Tab can leave for browser chrome without firing focusin on another page element.
  // Check after its native action, independently of pointer focus transitions.
  const leaveByTab = event => {
    if (event.key !== 'Tab') return;
    setTimeout(() => {
      if (menu.isConnected && !menu.contains(document.activeElement)) closeHeaderMenu();
    }, 0);
  };
  document.addEventListener('focusin', leave);
  menu.addEventListener('keydown', leaveByTab);
  return () => {
    observer.disconnect();
    document.removeEventListener('focusin', leave);
    menu.removeEventListener('keydown', leaveByTab);
  };
}

// Resolve current nodes at activation time; only eligible prefix links consume context access.
export function attachSplitToHandlers(container, { getNode, getSnapshot, dispatch, getRevision }) {
  const actions = createSplitToActions({ getNode, getSnapshot, dispatch, getRevision });

  // Pointer and keyboard context actions share budgeting and the same transaction.
  function open(node, trigger) {
    const token = actions.capture(node.id);
    if (!token) return;
    const menu = document.createElement('div');
    menu.className = 'range-style-menu split-to-menu';
    menu.id = `split-to-menu-${node.id}`;
    menu.setAttribute('role', 'dialog');
    const title = document.createElement('h3');
    title.id = `${menu.id}-title`;
    title.className = 'split-to-title';
    title.textContent = `Split ${node.subnet.toString()} to`;
    menu.setAttribute('aria-labelledby', title.id);
    menu.appendChild(title);
    const hint = document.createElement('p');
    hint.className = 'split-to-hint';
    hint.id = `${menu.id}-hint`;
    hint.textContent = sequenceHint(token);
    menu.setAttribute('aria-describedby', hint.id);
    menu.appendChild(hint);
    for (let target = node.subnet.prefix + 1; target <= 30; target++) {
      const status = actions.preview(token, target);
      menu.appendChild(createTarget(target, status, () => {
        closeHeaderMenu();
        const outcome = actions.apply(token, target, id => {
          container.querySelector(`tr[data-leaf-id="${id}"]`)?.focus({ preventScroll: false });
        });
        if (outcome.rejected) {
          showToast(outcome.error, 'warning', 5000);
          container.querySelector(`.splitter-divide-link[data-node-id="${node.id}"]`)?.focus();
        }
      }));
    }
    menu.addEventListener('keydown', event => navigateOptions(event, menu));
    anchorAndShow(menu, trigger, watchMenu(menu, container));
  }

  // No click listener belongs here: the prefix's existing left-click divides once.
  function contextAction(event) {
    const trigger = event.target.closest('.splitter-divide-link');
    if (!trigger) return;
    const node = getNode(Number(trigger.dataset.nodeId));
    if (!canSplitTo(node)) return;
    event.preventDefault();
    open(node, trigger);
  }
  container.addEventListener('contextmenu', contextAction);
  // Keyboard context invocation adds no control or extra tab stop to the grid.
  container.addEventListener('keydown', event => {
    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) contextAction(event);
  });
}
