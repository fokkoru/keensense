// OpenAI Structured Outputs JSON schemas.
// Root must be an object. All properties are required. Optional values use anyOf with null.

const stepDef = {
  type: 'object' as const,
  properties: {
    op: {
      type: 'string' as const,
      enum: [
        'select',
        'selectAll',
        'filterText',
        'readText',
        'readAttr',
        'readData',
        'readScriptJson',
        'trim',
        'replace',
        'extractNumber',
        'extractCurrency',
        'stripNonNumeric',
        'first',
        'last',
        'index',
        'join',
      ],
    },
    css: { anyOf: [{ type: 'string' as const }, { type: 'null' as const }] },
    fallback: {
      anyOf: [
        { type: 'array' as const, items: { type: 'string' as const } },
        { type: 'null' as const },
      ],
    },
    includes: { anyOf: [{ type: 'string' as const }, { type: 'null' as const }] },
    name: { anyOf: [{ type: 'string' as const }, { type: 'null' as const }] },
    path: { anyOf: [{ type: 'string' as const }, { type: 'null' as const }] },
    search: { anyOf: [{ type: 'string' as const }, { type: 'null' as const }] },
    with: { anyOf: [{ type: 'string' as const }, { type: 'null' as const }] },
    format: {
      anyOf: [{ type: 'string' as const, enum: ['us', 'eu', 'auto'] }, { type: 'null' as const }],
    },
    value: { anyOf: [{ type: 'number' as const }, { type: 'null' as const }] },
    separator: { anyOf: [{ type: 'string' as const }, { type: 'null' as const }] },
  },
  required: [
    'op',
    'css',
    'fallback',
    'includes',
    'name',
    'path',
    'search',
    'with',
    'format',
    'value',
    'separator',
  ],
  additionalProperties: false,
};

const fieldRecipeDef = {
  type: 'object' as const,
  properties: {
    steps: { type: 'array' as const, items: stepDef },
    optional: { anyOf: [{ type: 'boolean' as const }, { type: 'null' as const }] },
  },
  required: ['steps', 'optional'],
  additionalProperties: false,
};

const nullableFieldRecipe = {
  anyOf: [fieldRecipeDef, { type: 'null' as const }],
};

export const RECIPE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    version: { type: 'number', enum: [1] },
    fields: {
      type: 'object',
      properties: {
        currentPrice: fieldRecipeDef,
        currency: nullableFieldRecipe,
        listPrice: nullableFieldRecipe,
        discountPercent: nullableFieldRecipe,
        sku: nullableFieldRecipe,
        title: nullableFieldRecipe,
        availability: nullableFieldRecipe,
      },
      required: [
        'currentPrice',
        'currency',
        'listPrice',
        'discountPercent',
        'sku',
        'title',
        'availability',
      ],
      additionalProperties: false,
    },
  },
  required: ['version', 'fields'],
  additionalProperties: false,
};

export const ENRICHMENT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    sku: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    normalizedTitle: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    description: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    category: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    listPrice: { anyOf: [{ type: 'number' }, { type: 'null' }] },
    discountPercent: { anyOf: [{ type: 'number' }, { type: 'null' }] },
    currency: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    country: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    storeType: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    availability: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    variants: {
      anyOf: [
        {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              value: { type: 'string' },
              type: { anyOf: [{ type: 'string' }, { type: 'null' }] },
            },
            required: ['label', 'value', 'type'],
            additionalProperties: false,
          },
        },
        { type: 'null' },
      ],
    },
  },
  required: [
    'sku',
    'normalizedTitle',
    'description',
    'category',
    'listPrice',
    'discountPercent',
    'currency',
    'country',
    'storeType',
    'availability',
    'variants',
  ],
  additionalProperties: false,
};
