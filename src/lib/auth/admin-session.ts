import { isAdminEmail } from './admin-emails';

import type { Auth } from './create-auth';

/** What the app knows about the signed-in admin. */
export type Session = { userId: string; email: string };

/**
 * Resolves the Better Auth session carried by these headers, reading the session row from
 * the database every time (no cookie cache, no refresh), and accepts it only while its
 * email is still in the allowlist: removing an address from ADMIN_EMAILS locks that admin
 * out immediately. Any failure reads as "no session".
 */
export async function resolveAdminSession(
  auth: Auth,
  headers: Headers,
  adminEmails: readonly string[],
): Promise<Session | null> {
  const result = await auth.api
    .getSession({ headers, query: { disableCookieCache: true, disableRefresh: true } })
    .catch(() => null);
  if (!result) return null;
  if (!isAdminEmail(result.user.email, adminEmails)) return null;
  return { userId: result.user.id, email: result.user.email };
}
