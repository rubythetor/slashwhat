// Small explicit DOM boundary for testing real view handlers without dependencies.
export function fakeDocument() {
  const listeners = new Map();
  const document = { activeElement: null, listeners,
    addEventListener(type, fn) { listeners.set(type, fn); },
    removeEventListener(type, fn) { if (listeners.get(type) === fn) listeners.delete(type); },
    createElement(tag) {
      const el = { tagName: tag.toUpperCase(), children: [], attributes: {}, style: {}, listeners: new Map(), value: '',
        className: '', textContent: '', isConnected: true,
        setAttribute(key, value) { this.attributes[key] = String(value); },
        getAttribute(key) { return this.attributes[key] ?? null; },
        appendChild(child) { this.children.push(child); child.parent = this; return child; },
        append(...children) { children.forEach(child => this.appendChild(child)); },
        insertAdjacentElement(_position, child) { this.parent?.appendChild(child); },
        addEventListener(type, fn) { this.listeners.set(type, fn); },
        removeEventListener(type, fn) { if (this.listeners.get(type) === fn) this.listeners.delete(type); },
        focus() { document.activeElement = this; }, select() {},
        contains(child) { return this === child || this.children.some(el => el.contains(child)); },
        remove() { this.isConnected = false; if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); },
        querySelectorAll(selector) {
          const match = child => selector.split(',').some(s => s.trim().toUpperCase() === child.tagName);
          return this.children.flatMap(child => [...(match(child) ? [child] : []), ...child.querySelectorAll(selector)]);
        },
        querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; },
        getBoundingClientRect() { return { left: 0, top: 0, bottom: 20, width: 100, height: 40 }; },
        click() { this.listeners.get('click')?.({ stopPropagation() {} }); },
      };
      el.classList = {
        add(...names) { el.className = [...new Set([...el.className.split(' ').filter(Boolean), ...names])].join(' '); },
        remove(...names) { el.className = el.className.split(' ').filter(x => !names.includes(x)).join(' '); },
        contains(name) { return el.className.split(' ').includes(name); },
        toggle(name, force = !this.contains(name)) { this[force ? 'add' : 'remove'](name); return force; },
      };
      return el;
    },
    querySelector() { return null; },
    getElementById() { return null; },
  };
  document.body = document.createElement('body');
  return document;
}
