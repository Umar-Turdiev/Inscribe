import { DEFAULT_GEMINI_API_BASE_URL } from './gemini-embedding';
import { RetrievalConfigOverrides } from './services/retrieval/retrieval-config';

export interface Settings {
  // cloud: Firestore records and Cloud Storage snapshots. memory: in-process, for local runs.
  store: 'cloud' | 'memory';
  bucket?: string;
  // firebase: verify a Firebase ID token. none: trust X-Tenant-Id, for local runs only.
  auth: 'firebase' | 'none';
  geminiApiKey?: string;
  geminiApiBaseUrl: string;
  // Overrides of the pipeline defaults, as the app's RETRIEVAL_CONFIG token supplies them.
  retrievalConfig: RetrievalConfigOverrides;
  // Origins allowed to call the function; '*' allows any.
  corsOrigins: string[];
  sessionTtlHours: number;
}

// Reads the function's settings from its environment. A value it cannot use throws, so a
// misconfigured deployment fails at startup instead of on some later request.
export function readSettings(env: NodeJS.ProcessEnv = process.env): Settings {
  const store = oneOf(env, 'RETRIEVAL_STORE', ['cloud', 'memory'], 'cloud');
  const bucket = env['RETRIEVAL_BUCKET']?.trim() || undefined;
  if (store === 'cloud' && !bucket)
    throw new Error('RETRIEVAL_BUCKET is required when RETRIEVAL_STORE is cloud.');

  let retrievalConfig: RetrievalConfigOverrides = {};
  const configJson = env['RETRIEVAL_CONFIG']?.trim();
  if (configJson) {
    try {
      retrievalConfig = JSON.parse(configJson) as RetrievalConfigOverrides;
    } catch {
      throw new Error('RETRIEVAL_CONFIG is not valid JSON.');
    }
  }

  const sessionTtlHours = Number(env['SESSION_TTL_HOURS']?.trim() || 24);
  if (!Number.isFinite(sessionTtlHours) || sessionTtlHours <= 0)
    throw new Error('SESSION_TTL_HOURS must be a positive number.');

  const corsOrigins = (env['CORS_ORIGINS'] ?? '*')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  return {
    store,
    bucket,
    auth: oneOf(env, 'RETRIEVAL_AUTH', ['firebase', 'none'], 'firebase'),
    geminiApiKey: env['GEMINI_API_KEY']?.trim() || undefined,
    geminiApiBaseUrl: env['GEMINI_API_BASE_URL']?.trim() || DEFAULT_GEMINI_API_BASE_URL,
    retrievalConfig,
    corsOrigins: corsOrigins.length ? corsOrigins : ['*'],
    sessionTtlHours,
  };
}

// An environment variable restricted to a few values, with a default when it is unset.
function oneOf<T extends string>(
  env: NodeJS.ProcessEnv,
  name: string,
  values: readonly T[],
  fallback: T,
): T {
  const value = env[name]?.trim() || fallback;
  if (!values.includes(value as T))
    throw new Error(`${name} must be one of: ${values.join(', ')}.`);

  return value as T;
}
