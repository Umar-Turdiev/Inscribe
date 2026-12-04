import { F1CalendarService } from './f1-calendar';
import type { Request, Response } from '@google-cloud/functions-framework';
import { AuthError, TenantResolver } from './auth';
import { Caller, KnowledgeService, RequestError } from './knowledge-service';
import { ContextScope, RetrievalQuery } from './models/retrieval';
import { AppStorageService } from './app-storage';

// Files up to this size fit a 2nd gen function's 32 MB request limit once base64 adds a third.
export const DEFAULT_MAX_FILE_BYTES = 24 * 1024 * 1024;

const SCOPES: readonly ContextScope[] = ['session', 'app', 'personal'];

export interface HandlerOptions {
  service: KnowledgeService;
  resolveTenant: TenantResolver;
  corsOrigins: string[];
  maxFileBytes?: number;
  appStorage?: AppStorageService;
}

export type RetrievalHandler = (req: Request, res: Response) => Promise<void>;

// A failure with its own HTTP status.
class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type Route = (caller: Caller, body: Record<string, unknown>) => Promise<unknown>;

// The HTTP function: one route per KnowledgeBaseService method. Bodies are JSON; the session id
// travels in X-Session-Id. A route that returns nothing answers 204.
export function createHandler(options: HandlerOptions): RetrievalHandler {
  const { service, resolveTenant, corsOrigins } = options;
  const calendar = new F1CalendarService();
  const maxFileBytes = options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;

  const routes: Record<string, Route> = {
    'POST /app-storage': async (caller, body) => {
      if (!options.appStorage) throw new RequestError('App storage is unavailable.');
      return options.appStorage.handle(caller.tenant, body);
    },
    'POST /ingest-file': async (caller, body) => {
      const content = Buffer.from(requiredString(body, 'content', true), 'base64');
      if (content.length > maxFileBytes)
        throw new HttpError(413, `Files are limited to ${maxFileBytes} bytes.`);
      const status = await service.ingestFile(caller, {
        id: requiredString(body, 'id'),
        name: requiredString(body, 'name'),
        type: optionalString(body, 'type') ?? '',
        scope: scope(body['scope']),
        appId: optionalString(body, 'appId'),
        content,
      });

      return { status };
    },
    'POST /ingest-app-state': async (caller, body) => {
      const state = body['state'];
      if (!isObject(state))
        throw new RequestError('state must be a JSON object.');
      const status = await service.ingestAppState(
        caller,
        requiredString(body, 'appId'),
        requiredString(body, 'title'),
        state,
      );

      return { status };
    },
    'POST /remove-source': async (caller, body) => {
      await service.removeSource(caller, requiredString(body, 'id'));

      return undefined;
    },
    'POST /scope-source': async (caller, body) => ({ status: await service.moveSource(
      caller, requiredString(body, 'id'), scope(body['scope']), optionalString(body, 'appId'),
    ) }),
    'POST /retrieve': (caller, body) => service.retrieve(caller, query(body['query'])),
    'GET /sources': async (caller) => ({ sources: await service.sources(caller) }),
  };

  return async (req, res) => {
    applyCors(req, res, corsOrigins);
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    try {
      // Public schedule contains no user or tenant data.
      if (req.method === 'GET' && req.path === '/f1-calendar') {
        try { res.status(200).json(await calendar.get()); }
        catch { res.status(503).json({ error: 'The official F1 calendar is unavailable. Please retry.' }); }
        return;
      }
      const route = routes[`${req.method} ${req.path}`];
      if (!route)
        throw new HttpError(404, `No route for ${req.method} ${req.path}.`);
      const caller: Caller = {
        tenant: await resolveTenant(req.headers),
        sessionId: req.get('x-session-id')?.trim() || undefined,
      };
      if (req.method === 'POST' && !isObject(req.body))
        throw new RequestError('Expected a JSON object body.');
      const result = await route(caller, isObject(req.body) ? req.body : {});
      if (result === undefined)
        res.status(204).end();
      else
        res.status(200).json(result);
    } catch (error: unknown) {
      sendError(res, error);
    }
  };
}

// Maps a failure to its status. Unexpected errors are logged and answered without detail.
function sendError(res: Response, error: unknown): void {
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message });
  } else if (error instanceof RequestError) {
    res.status(400).json({ error: error.message });
  } else if (error instanceof AuthError) {
    res.status(401).json({ error: error.message });
  } else {
    console.error('[retrieval] Request failed:', error);
    res.status(500).json({ error: 'Internal error.' });
  }
}

// Lets the app's origin call the function from the browser, preflight included.
function applyCors(req: Request, res: Response, origins: string[]): void {
  const origin = req.get('origin');
  if (origins.includes('*')) {
    res.set('Access-Control-Allow-Origin', '*');
  } else if (origin && origins.includes(origin)) {
    res.set('Access-Control-Allow-Origin', origin);
    res.set('Vary', 'Origin');
  }
  res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Session-Id, X-Tenant-Id');
  res.set('Access-Control-Max-Age', '3600');
}

// A RetrievalQuery from a request body, checked field by field.
function query(value: unknown): RetrievalQuery {
  if (!isObject(value))
    throw new RequestError('query must be a JSON object.');
  const text = value['text'];
  if (typeof text !== 'string')
    throw new RequestError('query.text must be a string.');
  const scopes = value['scopes'];
  if (!Array.isArray(scopes))
    throw new RequestError('query.scopes must be an array.');
  const sourceIds = optionalStringArray(value['sourceIds'], 'query.sourceIds');
  const budgetTokens = optionalPositiveNumber(value['budgetTokens'], 'query.budgetTokens');

  return {
    text,
    scopes: scopes.map(scope),
    appId: optionalString(value, 'appId'),
    sourceIds,
    budgetTokens,
  };
}

function optionalStringArray(value: unknown, label: string): string[] | undefined {
  if (value === undefined)
    return undefined;
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string'))
    throw new RequestError(`${label} must be an array of strings.`);

  return value;
}

function optionalPositiveNumber(value: unknown, label: string): number | undefined {
  if (value === undefined)
    return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0)
    throw new RequestError(`${label} must be a positive number.`);

  return value;
}

function scope(value: unknown): ContextScope {
  if (!SCOPES.includes(value as ContextScope))
    throw new RequestError(`scope must be one of: ${SCOPES.join(', ')}.`);

  return value as ContextScope;
}

// A required string field. Empty strings are refused unless allowEmpty is set.
function requiredString(body: Record<string, unknown>, field: string, allowEmpty = false): string {
  const value = body[field];
  if (typeof value !== 'string' || (!allowEmpty && !value))
    throw new RequestError(`${field} must be a non-empty string.`);

  return value;
}

function optionalString(body: Record<string, unknown>, field: string): string | undefined {
  const value = body[field];
  if (value === undefined || value === null)
    return undefined;
  if (typeof value !== 'string')
    throw new RequestError(`${field} must be a string.`);

  return value;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
