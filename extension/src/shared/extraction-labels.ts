import type { ExtractionMethod } from './types';

/**
 * User-facing labels — describe WHAT the source is, not HOW it was parsed.
 * Use everywhere a label is shown to end users (popup, dashboard, logs).
 */
export const SOURCE_LABELS: Record<ExtractionMethod, string> = {
  schema_jsonld: 'Structured listing',
  open_graph: 'Page metadata',
  microdata: 'Embedded markup',
  dom_selector: 'Selector match',
  recipe: 'Site recipe',
  llm: 'AI extraction',
  platform_data: 'Platform data',
  availability_selector: 'Stock indicator',
};
