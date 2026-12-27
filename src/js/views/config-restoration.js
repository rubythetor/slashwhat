/*! © 2026 slashwhat. MIT License. */
// config-restoration.js — Decides how a saved plan replaces the working one.
// Restoration decisions precede live deserialization, which advances global
// node IDs, so a cancelled or stale restore must never have touched the tree.
import { analyzeVlanMigration } from '../core/vlan-migration.js';

// Freeze a private copy so review and later callbacks cannot change the candidate.
function immutableCopy(json) {
  const copy = JSON.parse(JSON.stringify(json));
  const pending = [copy];
  while (pending.length) {
    const value = pending.pop();
    Object.freeze(value);
    const children = Object.values(value).filter(child => child && typeof child === 'object');
    pending.push(...children);
  }
  return copy;
}

// The apply callback reports refusal either as a rejected transaction or a
// bare false; both mean the working plan was left untouched.
function wasRejected(result) {
  return Boolean(result?.rejected) || result === false;
}

// Dependencies make cancellation/storage races testable without a browser or global IDs.
export function createConfigRestorer({
  snapshot, apply, session, controller, persist,
  showReview, showRecovery, clearRecovery, saveCurrent, notice,
  dismissReview = () => {}, onLoaded = () => {},
}) {
  let generation = 0;
  let retained = [];
  let activeReview = null;

  // Recovery is explicit: manual work stays file-saveable while original storage is protected.
  function recover(candidate, source, message) {
    // Failed replacements may advance storage/backups; exact earlier bytes remain independent.
    if (!retained.some(item => item.source === source)) retained.push({ candidate, source });
    const original = retained[0];
    session.pause();
    notice(message);
    showRecovery({
      source: original.source,
      otherSources: retained.slice(1).map(item => item.source),
      saveCurrent,
      review: () => begin(false)(original.candidate, original.source),
    });
  }

  // A plan with no changed VLAN results and nothing awaiting recovery needs
  // no decision from the user: apply it, and confirm a load they asked for.
  function restoreDirectly(candidate, source, startup) {
    const result = apply(candidate, startup);
    if (wasRejected(result)) {
      controller.cancelPendingPersistence();
      recover(candidate, source,
        `Could not restore plan: ${result?.error || 'application rejected'}. Original retained.`);
      return false;
    }
    if (!startup) onLoaded();
    return true;
  }

  // Apply an accepted candidate and make it durable before discarding the
  // retained originals. Capacity can grow during restoration, so a rejected
  // transaction must never claim success.
  function commitAccepted(candidate, source, startup) {
    const result = apply(candidate, startup);
    if (wasRejected(result)) throw new Error(result?.error || 'application rejected');
    controller.cancelPendingPersistence();
    if (!persist()) {
      recover(candidate, source,
        'Autosave failed. Save current to keep the corrected plan; the original remains available.');
      return false;
    }
    retained = [];
    clearRecovery();
    notice('Plan restored with corrected VLAN calculations.');
    return true;
  }

  // Pause autosave and return the two outcomes of a review. Each rechecks
  // every boundary immediately before deserialization or resuming writes,
  // because the plan, the storage and the import can all change while the
  // dialog is open.
  function createDecision({ ticket, candidate, source, startup, revision }) {
    const pendingSave = controller.cancelPendingPersistence();
    const baseline = session.pause();
    let decided = false;

    // Only the first answer from the newest import counts.
    function settle() {
      if (decided || ticket !== generation) return false;
      decided = true;
      activeReview = null;
      return true;
    }

    // Accepting replaces the working plan only if nothing moved underneath the review.
    function accept() {
      if (!settle()) return false;
      if (snapshot() !== revision || !session.resume(baseline)) {
        recover(candidate, source,
          'Review is stale. Both plans are kept; Save current or Download original, then review again or reload.');
        return false;
      }
      try {
        return commitAccepted(candidate, source, startup);
      } catch (error) {
        recover(candidate, source, `Could not restore plan: ${error.message}. Original retained.`);
        return false;
      }
    }

    // Cancellation never reconstructs nodes or modifies the existing undo history.
    function cancel() {
      if (!settle()) return false;
      const mustProtectOriginal = startup || retained.length > 0
        || snapshot() !== revision || !session.resume(baseline);
      if (mustProtectOriginal) {
        recover(candidate, source,
          'Autosave paused to protect the original. Manual work needs Save before reload.');
      } else if (pendingSave) {
        controller.requestPersistence();
      }
      return true;
    }

    return { accept, cancel };
  }

  // A new import invalidates all earlier readers/dialog callbacks before asynchronous file IO.
  function begin(startup = false) {
    // Abandoned/invalid/newer readers cannot leave the previous review's pause stranded.
    if (activeReview) {
      activeReview.cancel();
      dismissReview();
    }
    const ticket = ++generation;
    // Capture before opening the picker. A slow reader must not replace later work.
    const revision = snapshot();
    return (json, source) => {
      if (ticket !== generation) return false;
      if (snapshot() !== revision) {
        notice('Plan changed during load. Choose the file again.');
        return false;
      }
      const candidate = immutableCopy(json);
      const report = analyzeVlanMigration(candidate);
      if (!report.required && !retained.length) return restoreDirectly(candidate, source, startup);

      const decision = createDecision({ ticket, candidate, source, startup, revision });
      if (!report.required) return decision.accept();
      activeReview = { cancel: decision.cancel };
      showReview({
        changes: report.changes,
        originalSource: source,
        onAccept: decision.accept,
        onCancel: decision.cancel,
        replacing: !startup,
        saveCurrent,
      });
      return false;
    };
  }

  return { begin, get reviewing() { return Boolean(activeReview); } };
}
