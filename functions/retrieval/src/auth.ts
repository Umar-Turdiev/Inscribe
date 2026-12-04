import type { IncomingHttpHeaders } from 'node:http';

// A request without a usable identity; the handler answers it with 401.
export class AuthError extends Error {}

// Works out whose knowledge base a request may use.
export type TenantResolver = (headers: IncomingHttpHeaders) => Promise<string>;

// Verifies the Firebase ID token in the Authorization header; its uid is the tenant. With
// anonymous sign-in every browser gets a uid without a login, so the app needs no sign-in screen.
export function firebaseTenant(
  verifyIdToken: (token: string) => Promise<{ uid: string }>,
): TenantResolver {
  return async (headers) => {
    const match = /^Bearer\s+(\S+)$/i.exec(headers.authorization ?? '');
    if (!match)
      throw new AuthError('Missing bearer token.');

    try {
      return (await verifyIdToken(match[1])).uid;
    } catch {
      throw new AuthError('Invalid or expired token.');
    }
  };
}

// Trusts the X-Tenant-Id header and falls back to 'local'. For local runs only: any caller can
// claim any tenant.
export function unverifiedTenant(): TenantResolver {
  return async (headers) => {
    const tenant = headers['x-tenant-id'];

    return (Array.isArray(tenant) ? tenant[0] : tenant)?.trim() || 'local';
  };
}
