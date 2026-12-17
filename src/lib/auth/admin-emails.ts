/**
 * The admin allowlist. `ADMIN_EMAILS` is comma-separated; matching ignores case and
 * surrounding whitespace, so "Basil@x.com , y@z.com" works as written.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function parseAdminEmails(raw: string | undefined): string[] {
  if (!raw) return [];
  return [
    ...new Set(
      raw
        .split(',')
        .map(normalizeEmail)
        .filter((email) => email.length > 0),
    ),
  ];
}

export function isAdminEmail(email: string, adminEmails: readonly string[]): boolean {
  return adminEmails.includes(normalizeEmail(email));
}
