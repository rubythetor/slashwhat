// Read the stored autosave back as live state, the way startup restores it
// once the restore coordinator has accepted the plan.
import { readAutosave } from '../../src/js/views/config-io.js';
import { deserializeConfig } from '../../src/js/core/config.js';

export function autoLoad() {
  const saved = readAutosave();
  return saved ? deserializeConfig(saved.json) : null;
}
