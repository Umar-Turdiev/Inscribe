export type FieldType = 'string' | 'number' | 'boolean';

export interface RecordCollection {
  name: string;
  fields: Record<string, FieldType>;
}

export interface CodeAppManifest {
  schemaVersion: 1;
  sdkVersion: 1;
  toolchain: 'react-tsx-v1';
  title: string;
  description: string;
  collections: RecordCollection[];
  capabilities?: Array<'reminders' | 'f1-calendar'>;
  widget: {
    caption: string;
    tone: 'teal' | 'violet' | 'rose' | 'orange' | 'blue' | 'neutral';
    surface: 'solid' | 'gradient';
  };
  actions: Array<{ id: 'open'; label: 'Open app'; presentation: 'open-app' }>;
}

export interface CodeAppArtifact {
  appId: string;
  versionId: string;
  createdAt: number;
  manifest: CodeAppManifest;
  source: string;
  css: string;
  javascript: string;
  digest: string;
  /** Set by the compiler when the source declares a top-level Widget component. */
  hasWidget?: boolean;
  diagnostics: string[];
  designReview?: Array<{ id: string; severity: 'refine' | 'note'; message: string }>;
  buildMetrics?: {
    attempts: number;
    elapsedMs: number;
    promptTokens: number | null;
    outputTokens: number | null;
    thinkingTokens?: number | null;
    cachedTokens?: number | null;
    usageComplete?: boolean;
  };
}

export interface CodeAppRecord {
  id: string;
  collection: string;
  value: Record<string, string | number | boolean>;
  updatedAt: number;
}

export const IDENTIFIER = /^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/;

export function validateManifest(value: unknown): CodeAppManifest {
  if (!value || typeof value !== 'object') throw new Error('Missing app manifest.');
  const manifest = value as Partial<CodeAppManifest>;
  if (manifest.schemaVersion !== 1 || manifest.sdkVersion !== 1 || manifest.toolchain !== 'react-tsx-v1') {
    throw new Error('Unsupported app manifest or SDK version.');
  }
  if (typeof manifest.title !== 'string' || !manifest.title.trim() || manifest.title.length > 80 ||
      typeof manifest.description !== 'string' || manifest.description.length > 500) {
    throw new Error('Invalid app title or description.');
  }
  if (!Array.isArray(manifest.collections) || manifest.collections.length > 8) {
    throw new Error('Invalid record collections.');
  }
  const names = new Set<string>();
  if (manifest.capabilities !== undefined && (!Array.isArray(manifest.capabilities) || manifest.capabilities.length > 2 || new Set(manifest.capabilities).size !== manifest.capabilities.length || manifest.capabilities.some(item => !['reminders', 'f1-calendar'].includes(item)))) {
    throw new Error('Unsupported app capability.');
  }
  for (const item of manifest.collections) {
    if (!item || typeof item.name !== 'string' || !IDENTIFIER.test(item.name) || names.has(item.name) ||
        !item.fields || typeof item.fields !== 'object' || Array.isArray(item.fields)) {
      throw new Error('Invalid or duplicate collection declaration.');
    }
    names.add(item.name);
    const entries = Object.entries(item.fields);
    if (entries.length > 24) throw new Error(`Too many fields in ${item.name}; use at most 24.`);
    for (const [name, type] of entries) {
      if (!IDENTIFIER.test(name) || name === '__proto__') {
        throw new Error(`Invalid field name ${item.name}.${name}.`);
      }
      if (type !== 'string' && type !== 'number' && type !== 'boolean') {
        throw new Error(`Invalid type for ${item.name}.${name}: ${String(type).slice(0, 40)}. Use string, number, or boolean.`);
      }
    }
  }
  const widget = manifest.widget;
  if (!widget || typeof widget.caption !== 'string' || widget.caption.length > 80 ||
      !['teal', 'violet', 'rose', 'orange', 'blue', 'neutral'].includes(widget.tone) ||
      !['solid', 'gradient'].includes(widget.surface)) {
    throw new Error('Invalid widget summary.');
  }
  if (!Array.isArray(manifest.actions) || manifest.actions.length !== 1 ||
      manifest.actions[0]?.id !== 'open' || manifest.actions[0]?.label !== 'Open app' ||
      manifest.actions[0]?.presentation !== 'open-app') {
    throw new Error('Only the supported Open app action may be registered.');
  }
  return manifest as CodeAppManifest;
}

export function validateRecord(
  manifest: CodeAppManifest,
  collectionName: string,
  value: unknown,
): Record<string, string | number | boolean> {
  const collection = manifest.collections.find((item) => item.name === collectionName);
  if (!collection) throw new Error('Collection is not granted to this app.');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Record must be an object.');
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length > 24 || JSON.stringify(record).length > 16_384) throw new Error('Record is too large.');
  for (const key of keys) {
    const type = collection.fields[key];
    const field = record[key];
    if (!type || typeof field !== type ||
        (type === 'number' && !Number.isFinite(field)) ||
        (type === 'string' && (field as string).length > 4_000)) {
      throw new Error(`Invalid record field: ${key}.`);
    }
  }
  return record as Record<string, string | number | boolean>;
}
