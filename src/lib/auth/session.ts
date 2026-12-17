import 'server-only';

import { cookies, headers } from 'next/headers';
import { redirect as nextRedirect } from 'next/navigation';
import { locale as rootLocale } from 'next/root-params';
import { cache } from 'react';

import { redirect } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';

import { resolveAdminSession, type Session } from './admin-session';
import { getAuth } from './auth';
import { getAuthEnv } from './auth-env';
import { EXPIRED_SESSION_COOKIE, LOGIN_PATH, SESSION_COOKIE } from './constants';

export type { Session };

export class UnauthorizedError extends Error {
  constructor() {
    super('Unauthorized');
    this.name = 'UnauthorizedError';
  }
}

/**
 * Ends the current session: deletes its row (so the token is dead even if the cookie
 * survives somewhere) and expires the cookie. For Server Actions and Route Handlers only.
 */
export async function deleteSession(): Promise<void> {
  await getAuth()
    .api.signOut({ headers: await headers() })
    .catch(() => undefined);
  // Better Auth expires it too; set it explicitly so the `__Host-` attributes always match.
  (await cookies()).set(EXPIRED_SESSION_COOKIE);
}

/**
 * Full session check (data access layer): the session row exists and hasn't expired, and
 * its email is still in ADMIN_EMAILS. Memoized per request.
 */
export const verifySession = cache(async (): Promise<Session | null> =>
  resolveAdminSession(getAuth(), await headers(), getAuthEnv().adminEmails),
);

/** For Server Components: redirects to the localized login page when unauthenticated. */
export async function requireSession(): Promise<Session> {
  const session = await verifySession();
  if (session) return session;

  const param = await rootLocale();
  const locale = routing.locales.find((l) => l === param) ?? routing.defaultLocale;

  // A cookie that passed the proxy's presence check but failed here is stale: clear it first.
  if ((await cookies()).has(SESSION_COOKIE)) {
    nextRedirect(`/api/auth/session-expired?locale=${locale}`);
  }
  return redirect({ href: LOGIN_PATH, locale });
}

/** For Server Actions / Route Handlers: throws `UnauthorizedError` when unauthenticated. */
export async function assertSession(): Promise<Session> {
  const session = await verifySession();
  if (!session) throw new UnauthorizedError();
  return session;
}
