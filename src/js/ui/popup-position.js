/*! © 2026 slashwhat. MIT License. */
// Menus and editors need the same viewport safety even when their anchors move.

// Prefer an unobscured anchor, then clamp oversize content with internal scrolling.
export function popupPlacement(anchor, size, viewport, { gap = 4, margin = 8 } = {}) {
  const maxHeight = Math.max(1, viewport.height - 2 * margin);
  const maxWidth = Math.max(1, viewport.width - 2 * margin);
  const height = Math.min(size.height, maxHeight);
  const width = Math.min(size.width, maxWidth);
  const below = anchor.bottom + gap;
  const above = anchor.top - height - gap;
  const preferred = below + height <= viewport.height - margin ? below : above;
  return {
    top: Math.max(margin, Math.min(preferred, viewport.height - margin - height)),
    left: Math.max(margin, Math.min(anchor.left, viewport.width - margin - width)),
    maxHeight, maxWidth,
  };
}

// Keep a live editor usable during scrolling/resizing and release listeners on dismissal.
export function positionPopup(popup, anchor, options) {
  function reposition(event) {
    if (event?.target?.nodeType && popup.contains(event.target)) return;
    popup.style.maxHeight = Math.max(1, window.innerHeight - 16) + 'px';
    popup.style.maxWidth = Math.max(1, window.innerWidth - 16) + 'px';
    popup.style.boxSizing = 'border-box';
    popup.style.overflowY = 'auto';
    const placement = popupPlacement(anchor.getBoundingClientRect(), popup.getBoundingClientRect(),
      { width: window.innerWidth, height: window.innerHeight }, options);
    popup.style.position = 'fixed';
    popup.style.top = placement.top + 'px';
    popup.style.left = placement.left + 'px';
  }
  reposition();
  window.addEventListener?.('resize', reposition);
  document.addEventListener('scroll', reposition, true);
  return () => {
    window.removeEventListener?.('resize', reposition);
    document.removeEventListener('scroll', reposition, true);
  };
}
