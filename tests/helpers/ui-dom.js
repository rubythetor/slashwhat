// A dependency-free DOM boundary for behavioral UI tests. It supports element
// identity, selectors and event propagation; browser tests cover native layout,
// parsing, pointer ordering and focus traversal that this fixture does not model.
export function uiDom(t) {
  const originals = new Map();
  const install = (key, value) => { originals.set(key, globalThis[key]); globalThis[key] = value; };
  const handlers = new WeakMap();
  const listen = target => {
    handlers.set(target, []);
    target.addEventListener = (type, fn, options) => handlers.get(target).push({ type, fn,
      capture: options === true || options?.capture === true, once: options?.once === true });
    target.removeEventListener = (type, fn, options) => {
      const capture = options === true || options?.capture === true;
      handlers.set(target, handlers.get(target).filter(h => !(h.type === type && h.fn === fn && h.capture === capture)));
    };
    target.dispatchEvent = event => fire(event.type, target, event);
    return target;
  };
  const document = listen({ activeElement: null, readyState: 'loading', visibilityState: 'visible' });
  // Reflect dataset values as attributes because application markup and handlers use both forms.
  const dataKey = name => name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
  const matches = (el, selector) => selector.split(',').some(part => {
    part = part.trim();
    const attrs = [...part.matchAll(/\[([^\]=]+)(?:=["']?([^\]"']*)["']?)?\]/g)];
    if (attrs.some(([, name, value]) => value === undefined ? !el.hasAttribute(name) : el.getAttribute(name) !== value)) return false;
    const bare = part.replace(/\[[^\]]*\]/g, '');
    const tag = bare.match(/^[a-z][\w-]*/i)?.[0];
    if (tag && el.tagName !== tag.toUpperCase()) return false;
    const id = bare.match(/#([\w-]+)/)?.[1];
    if (id && el.id !== id) return false;
    return [...bare.matchAll(/\.([\w-]+)/g)].every(([, name]) => el.classList.contains(name));
  });
  const descendants = el => (el.children || []).flatMap(child => [child, ...descendants(child)]);
  const query = (root, selector) => {
    const parts = selector.trim().split(/\s+/);
    return descendants(root).filter(el => {
      if (!matches(el, parts.at(-1))) return false;
      let parent = el.parent;
      for (let i = parts.length - 2; i >= 0; i--) {
        while (parent && !parent.matches?.(parts[i])) parent = parent.parent;
        if (!parent) return false;
        parent = parent.parent;
      }
      return true;
    });
  };
  // Capture runs before target/bubble handlers; stopPropagation preserves same-target listeners.
  function fire(type, target, properties = {}) {
    const event = { type, target, button: 0, defaultPrevented: false, stopped: false,
      preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, ...properties };
    const path = []; for (let el = target; el; el = el.parent) path.push(el);
    const invoke = (el, capture) => {
      for (const h of [...(handlers.get(el) || [])]) {
        if (h.type !== type || h.capture !== capture) continue;
        if (h.once) el.removeEventListener(type, h.fn, capture);
        h.fn(event);
      }
    };
    for (const el of [...path].reverse()) { invoke(el, true); if (event.stopped) return event; }
    for (const el of path) { invoke(el, false); if (event.stopped) break; }
    return event;
  }
  function element(tag, props = {}, parent = null) {
    let ownText = '';
    const attrs = new Map();
    const el = listen({ tagName: tag.toUpperCase(), children: [], parent: null, dataset: {}, className: '', value: '',
      isConnected: true, style: { setProperty(key, value) { this[key] = value; } },
      get textContent() { return ownText + this.children.map(child => child.textContent).join(''); },
      set textContent(value) { ownText = String(value); this.children = []; },
      get parentNode() { return this.parent; }, get parentElement() { return this.parent; },
      setAttribute(name, value) { if (name === 'id') this.id = String(value); else if (name.startsWith('data-')) this.dataset[dataKey(name)] = String(value); else attrs.set(name, String(value)); },
      getAttribute(name) { if (name === 'id') return this.id ?? null; if (name.startsWith('data-')) return this.dataset[dataKey(name)] ?? null; return attrs.get(name) ?? null; },
      hasAttribute(name) { return this.getAttribute(name) !== null; },
      appendChild(child) { child.parent = this; this.children.push(child); return child; },
      append(...children) { children.forEach(child => this.appendChild(child)); },
      removeChild(child) { child.remove(); },
      remove() { this.isConnected = false; if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); this.parent = null; },
      replaceWith(next) { const parent = this.parent; if (!parent) return; const index = parent.children.indexOf(this); this.remove(); parent.children.splice(index, 0, next); next.parent = parent; },
      insertAdjacentElement(_where, child) { this.parent?.appendChild(child); },
      matches(selector) { return matches(this, selector); },
      closest(selector) { for (let el = this; el?.matches; el = el.parent) if (el.matches(selector)) return el; return null; },
      querySelectorAll(selector) { return query(this, selector); },
      querySelector(selector) { return query(this, selector)[0] ?? null; },
      contains(child) { return this === child || descendants(this).includes(child); },
      focus() { document.activeElement = this; }, select() {}, setSelectionRange() {},
      click() { return fire('click', this); },
      getBoundingClientRect() { return { left: 0, right: 100, top: 0, bottom: 30, width: 100, height: 30 }; },
    });
    el.classList = {
      contains: name => el.className.split(' ').includes(name),
      add: (...names) => { el.className = [...new Set([...el.className.split(' ').filter(Boolean), ...names])].join(' '); },
      remove: (...names) => { el.className = el.className.split(' ').filter(name => !names.includes(name)).join(' '); },
      toggle: (name, force = !el.classList.contains(name)) => { el.classList[force ? 'add' : 'remove'](name); return force; },
    };
    Object.assign(el, props);
    parent?.appendChild(el);
    return el;
  }
  document.createElement = tag => element(tag);
  document.documentElement = element('html'); document.documentElement.parent = document;
  document.body = element('body', {}, document.documentElement);
  document.children = [document.documentElement];
  document.querySelectorAll = selector => query(document, selector);
  document.querySelector = selector => query(document, selector)[0] ?? null;
  document.getElementById = id => descendants(document).find(el => el.id === id) ?? null;
  const window = listen({ innerWidth: 1200, innerHeight: 800, matchMedia: () => ({ matches: false, addEventListener() {} }) });
  const storage = new Map([['slashwhat-hero-seen', 'true']]);
  const timers = new Map(); let nextTimer = 0;
  install('document', document); install('window', window); install('location', { origin: 'https://example.test' });
  install('localStorage', { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)), removeItem: key => storage.delete(key) });
  install('requestAnimationFrame', fn => fn());
  install('setTimeout', fn => { const id = ++nextTimer; timers.set(id, fn); return id; });
  install('clearTimeout', id => timers.delete(id));
  install('confirm', () => true);
  t.after(() => { for (const [key, value] of originals) globalThis[key] = value; });
  return { document, window, storage, element, fire, timers, install,
    flush() { const pending = [...timers.values()]; timers.clear(); pending.forEach(fn => fn()); } };
}
