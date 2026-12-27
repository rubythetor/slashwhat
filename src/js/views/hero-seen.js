/*! © 2026 slashwhat. MIT License. */
// hero-seen.js — Browser-local first-interaction state for the empty hero.

const HERO_SEEN_KEY = 'slashwhat-hero-seen';

// Keep onboarding as a one-time aid while making repeat empty visits immediate.
export function hasSeenHero(storage) {
  try {
    return (storage ?? localStorage).getItem(HERO_SEEN_KEY) === 'true';
  } catch {
    return false;
  }
}

// Treat storage as best-effort because blocked localStorage should not affect subnet planning.
export function markHeroSeen(storage) {
  try {
    (storage ?? localStorage).setItem(HERO_SEEN_KEY, 'true');
  } catch {
    // Ignore unavailable storage; the in-memory hero dismissal still works.
  }
}

// Centralize the render predicate so first-visit and current-session state stay aligned.
export function shouldRenderEmptyHero(entries, heroState, storage) {
  return entries.length === 0 && !heroState.dismissed && !hasSeenHero(storage);
}
