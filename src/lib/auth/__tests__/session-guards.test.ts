import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The guards every page (via the data-access queries and the dashboard layout) and every
 * Server Action (via authedAction) rely on. Framework pieces are mocked; the guard logic
 * and Better Auth's session resolution are mocked at the `resolveAdminSession` boundary,
 * which otp-flow.test.ts covers against a real Better Auth instance.
 */
const state = vi.hoisted(() => ({
  session: null as { userId: string; email: string } | null,
  cookieNames: new Set<string>(),
}));

vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(new Headers()),
  cookies: () =>
    Promise.resolve({
      has: (name: string) => state.cookieNames.has(name),
      set: vi.fn(),
    }),
}));
vi.mock('next/root-params', () => ({ locale: () => Promise.resolve('en') }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_REDIRECT')) throw error;
  },
}));
vi.mock('@/i18n/navigation', () => ({
  redirect: ({ href, locale }: { href: string; locale: string }) => {
    throw new Error(`NEXT_REDIRECT:/${locale}${href}`);
  },
}));
vi.mock('../auth', () => ({ getAuth: () => ({}) }));
vi.mock('../auth-env', () => ({ getAuthEnv: () => ({ adminEmails: ['admin@test.local'] }) }));
vi.mock('../admin-session', () => ({
  resolveAdminSession: () => Promise.resolve(state.session),
}));

const { requireSession, assertSession, UnauthorizedError } = await import('../session');
const { authedAction } = await import('@/lib/safe-action');
const { SESSION_COOKIE } = await import('../constants');

beforeEach(() => {
  state.session = null;
  state.cookieNames.clear();
});

describe('requireSession (pages)', () => {
  it('redirects to the localized login page without a session', async () => {
    await expect(requireSession()).rejects.toThrow('NEXT_REDIRECT:/en/login');
  });

  it('sends a stale cookie (row gone or expired) through session-expired to clear it', async () => {
    state.cookieNames.add(SESSION_COOKIE);
    await expect(requireSession()).rejects.toThrow(
      'NEXT_REDIRECT:/api/auth/session-expired?locale=en',
    );
  });

  it('returns the session when the database has it', async () => {
    state.session = { userId: 'u1', email: 'admin@test.local' };
    await expect(requireSession()).resolves.toEqual(state.session);
  });
});

describe('Server Actions', () => {
  it('assertSession throws UnauthorizedError without a session', async () => {
    await expect(assertSession()).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('authedAction returns "unauthorized" and never runs the handler without a session', async () => {
    const handler = vi.fn(() => Promise.resolve({ ok: true as const, data: undefined }));
    const action = authedAction(handler);
    await expect(action()).resolves.toEqual({ ok: false, error: 'unauthorized' });
    expect(handler).not.toHaveBeenCalled();
  });

  it('authedAction runs the handler with the session', async () => {
    state.session = { userId: 'u1', email: 'admin@test.local' };
    const handler = vi.fn(() => Promise.resolve({ ok: true as const, data: 1 }));
    await expect(authedAction(handler)()).resolves.toEqual({ ok: true, data: 1 });
    expect(handler).toHaveBeenCalledWith(state.session);
  });
});
