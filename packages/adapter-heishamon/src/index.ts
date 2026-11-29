export { HeishaMonAdapter, type HeishaMonOptions, type Publisher } from './adapter.js';
export { CommandManager, type CommandSpec, type CommandEvent } from './commands.js';
export { applyTopic, dutyPercentToRaw, dutyRawToPercent, modelInfo, MODE_FROM_TOP4, MODE_TO_SET9, TOPIC_SETTERS } from './topics.js';
export { MODELS } from './data/models.js';

/**
 * Looks at topics seen on the broker and returns base topics that look like
 * a HeishaMon (they publish <base>/main/Heatpump_State).
 */
export function detectPrefixes(topics: Iterable<string>): string[] {
  const out = new Set<string>();
  for (const t of topics) {
    const m = /^(.+)\/main\/Heatpump_State$/.exec(t);
    if (m) out.add(m[1]!);
  }
  return [...out];
}
