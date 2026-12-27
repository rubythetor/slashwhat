/*! © 2026 slashwhat. MIT License. */
// A missing static resource can return successful homepage HTML; status alone is insufficient.

// Only actual source responses may appear under a module title, on dev and bundled hosts.
export async function loadModuleSource(path, fetcher = fetch) {
  if (!/^(core|views|ui|api|ai)\/[\w.-]+\.js$/.test(path)) throw new Error('Invalid source path');
  for (const prefix of ['/js/', '/source/js/']) {
    try {
      const response = await fetcher(prefix + path);
      if (!response.ok) continue;
      const type = response.headers.get('content-type') || '';
      if (!/(?:javascript|ecmascript|text\/plain)/i.test(type)) continue;
      const text = await response.text();
      // Module comments may mention HTML; only a document beginning is a fallback response.
      const beginning = text.slice(0, 512).replace(/^(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*(?:\n|$))+/, '');
      if (!text.trim() || /^(?:<!doctype\s+html|<html[\s>]|<!--)/i.test(beginning)) continue;
      return text;
    } catch { /* A failed dev URL must still try the independently served source copy. */ }
  }
  throw new Error('Could not load JavaScript source. Please try again or browse the repository.');
}
