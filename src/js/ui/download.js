/*! © 2026 slashwhat. MIT License. */
// download.js — Hand a generated file to the browser's download manager.
// Save, CSV export and original-file recovery all need the same object-URL
// dance; one copy keeps the revocation timing consistent between them.

// How long the object URL stays valid after the click. Downloads start
// asynchronously, so revoking immediately can cancel them in some browsers.
const REVOKE_DELAY_MS = 1000;

// Trigger a download of an in-memory blob under the given filename, then
// release the object URL so repeated exports do not leak memory.
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}
