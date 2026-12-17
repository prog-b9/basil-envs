import { afterEach, describe, expect, it, vi } from 'vitest';

import { isAdminEmail, parseAdminEmails } from '../admin-emails';
import { resolveBaseUrl } from '../auth-env';

describe('ADMIN_EMAILS', () => {
  it('splits on commas, trims, lowercases and de-duplicates', () => {
    expect(parseAdminEmails(' Basil@X.com , y@z.com,,basil@x.com ')).toEqual([
      'basil@x.com',
      'y@z.com',
    ]);
    expect(parseAdminEmails(undefined)).toEqual([]);
  });

  it('matches case-insensitively and never by substring', () => {
    const list = parseAdminEmails('admin@x.com');
    expect(isAdminEmail(' ADMIN@X.COM ', list)).toBe(true);
    expect(isAdminEmail('admin@x.co', list)).toBe(false);
    expect(isAdminEmail('xadmin@x.com', list)).toBe(false);
    expect(isAdminEmail('', list)).toBe(false);
  });
});

describe('baseURL', () => {
  const app = 'https://vault.example.com';

  it('prefers BETTER_AUTH_URL, then https://VERCEL_URL, then NEXT_PUBLIC_APP_URL', () => {
    expect(
      resolveBaseUrl({
        BETTER_AUTH_URL: 'https://auth.example.com',
        VERCEL_URL: 'x.vercel.app',
        NEXT_PUBLIC_APP_URL: app,
      }),
    ).toBe('https://auth.example.com');
    expect(resolveBaseUrl({ VERCEL_URL: 'x-git-feat.vercel.app', NEXT_PUBLIC_APP_URL: app })).toBe(
      'https://x-git-feat.vercel.app',
    );
    expect(resolveBaseUrl({ NEXT_PUBLIC_APP_URL: app })).toBe(app);
  });
});

describe('getAuthEnv', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  async function load(env: Record<string, string>) {
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    vi.resetModules();
    return (await import('../auth-env')).getAuthEnv;
  }

  it('fails with a readable message that names the variables but never echoes values', async () => {
    const getAuthEnv = await load({
      BETTER_AUTH_SECRET: 'short-secret-value',
      ADMIN_EMAILS: 'not-an-email',
    });
    expect(getAuthEnv).toThrow(/BETTER_AUTH_SECRET/);
    expect(getAuthEnv).toThrow(/ADMIN_EMAILS/);
    expect(getAuthEnv).not.toThrow(/short-secret-value/);
  });

  it('parses a valid environment', async () => {
    const getAuthEnv = await load({
      BETTER_AUTH_SECRET: 'x'.repeat(48),
      BETTER_AUTH_URL: '',
      VERCEL_URL: '',
      NEXT_PUBLIC_APP_URL: 'https://vault.example.com',
      ADMIN_EMAILS: 'A@x.com, b@y.com',
    });
    expect(getAuthEnv()).toEqual({
      secret: 'x'.repeat(48),
      baseURL: 'https://vault.example.com',
      adminEmails: ['a@x.com', 'b@y.com'],
    });
  });
});
