/**
 * One readable line for a failed script. Drizzle wraps driver errors as "Failed query: …"
 * and keeps the database's own message (and SQLSTATE code) in `cause`; show that.
 * Connection strings never appear in these messages.
 */
export function describeDbError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause: unknown = error.cause;
  if (cause instanceof Error) {
    const code = (cause as { code?: unknown }).code;
    const detail = `${cause.message}${typeof code === 'string' ? ` (${code})` : ''}`;
    // The query text and parameters add noise, not information.
    const summary = error.message.startsWith('Failed query') ? 'Query failed' : error.message;
    return `${summary}: ${detail}`;
  }
  return error.message;
}
