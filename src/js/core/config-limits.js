/*! © 2026 slashwhat. MIT License. */
// One capacity contract keeps every accepted editor state loadable as a file.
export const MAX_CONFIG_NODES = 4095;
export const MAX_CONFIG_BYTES = 8 * 1024 * 1024;

// Runtime history metadata is not part of the downloaded plan; reserve the
// timestamp omitted by undo snapshots so boundary edits still fit when saved.
function durableConfig(config) {
  const { _runtimeLayout, ...durable } = config;
  durable.exportedAt ??= '2000-01-01T00:00:00.000Z';
  return durable;
}

// Pretty-printed UTF-8, rather than string length, matches actual downloaded bytes.
export function configCapacityError(config) {
  const nodes = (config.trees || []).reduce((total, tree) => total + (tree?.nodes?.length || 0), 0);
  if (nodes > MAX_CONFIG_NODES) return `Config too large: ${nodes} nodes (max ${MAX_CONFIG_NODES})`;
  const bytes = new TextEncoder().encode(JSON.stringify(durableConfig(config), null, 2)).length;
  return bytes > MAX_CONFIG_BYTES ? 'Config too large: saved file exceeds 8 MiB' : null;
}

// Save and autosave must reject the same states as Load, before replacing a backup.
export function encodeConfig(config) {
  const error = configCapacityError(config);
  if (error) throw new RangeError(error);
  return JSON.stringify(durableConfig(config), null, 2);
}
