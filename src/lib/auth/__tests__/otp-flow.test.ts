import { memoryAdapter } from 'better-auth/adapters/memory';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resolveAdminSession } from '../admin-session';
import { OTP_EXPIRY_MINUTES, OTP_MAX_ATTEMPTS, SESSION_TTL_SECONDS } from '../constants';
import { createAuth, type Auth } from '../create-auth';
import { otpFailureReason } from '../otp-errors';

const ADMIN = 'admin@test.local';
const OUTSIDER = 'someone@else.test';
const COOKIE = '__Host-vault_session';

let auth: Auth;
type Row = Record<string, unknown>;
let db: { user: Row[]; session: Row[]; account: Row[]; verification: Row[] };
let sent: { email: string; otp: string }[];
let adminEmails: string[];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-17T09:00:00Z') });
  db = { user: [], session: [], account: [], verification: [] };
  sent = [];
  adminEmails = [ADMIN];
  auth = createAuth({
    database: memoryAdapter(db),
    secret: 's'.repeat(48),
    baseURL: 'https://vault.test',
    adminEmails,
    sendOtp: (message) => {
      sent.push(message);
      return Promise.resolve();
    },
    cookie: { name: COOKIE, secure: true },
  });
});

afterEach(() => {
  vi.useRealTimers();
});

const minutes = (n: number) => n * 60_000;
const advance = (ms: number) => {
  vi.setSystemTime(Date.now() + ms);
};

async function requestCode(email = ADMIN): Promise<string | undefined> {
  await auth.api.sendVerificationOTP({ body: { email, type: 'sign-in' } });
  return sent.filter((m) => m.email === email.toLowerCase()).at(-1)?.otp;
}

/** Signs in; returns the Set-Cookie header, or the failure reason. */
async function signIn(code: string, email = ADMIN) {
  try {
    const { headers } = await auth.api.signInEmailOTP({
      body: { email, otp: code },
      returnHeaders: true,
    });
    return { ok: true as const, setCookie: headers.get('set-cookie') ?? '' };
  } catch (error) {
    return { ok: false as const, reason: otpFailureReason(error), error };
  }
}

const cookieHeader = (setCookie: string) => new Headers({ cookie: setCookie.split(';')[0] ?? '' });

const wrongCode = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

describe('email OTP sign-in', () => {
  it('sends a 6-digit code to an allowed email and signs in with it', async () => {
    const code = await requestCode();
    expect(code).toMatch(/^\d{6}$/);

    const result = await signIn(code ?? '');
    expect(result.ok).toBe(true);
    const session = await resolveAdminSession(
      auth,
      cookieHeader(result.ok ? result.setCookie : ''),
      adminEmails,
    );
    expect(session).toMatchObject({ email: ADMIN });
  });

  it('matches the allowlist case-insensitively', async () => {
    const code = await requestCode('Admin@Test.Local');
    expect(code).toBeDefined();
    expect(sent.at(-1)?.email).toBe(ADMIN);
    expect((await signIn(code ?? '', 'ADMIN@test.local')).ok).toBe(true);
  });

  it('never stores the code in clear text', async () => {
    const code = await requestCode();
    const stored = JSON.stringify(db.verification);
    expect(code).toBeDefined();
    expect(stored).not.toContain(code);
  });

  it('sets a __Host- cookie: HttpOnly, Secure, SameSite=Strict, Path=/, no Domain, 12 hours', async () => {
    const result = await signIn((await requestCode()) ?? '');
    if (!result.ok) throw result.error;
    const header = result.setCookie;
    expect(header).toMatch(new RegExp(`^${COOKIE}=`));
    expect(header).toContain('HttpOnly');
    expect(header).toContain('Secure');
    expect(header).toMatch(/SameSite=Strict/i);
    expect(header).toContain('Path=/');
    expect(header).not.toMatch(/Domain=/i);
    expect(header).toContain(`Max-Age=${SESSION_TTL_SECONDS}`);
    // Only the session cookie: no cached session data in the browser.
    expect(header).not.toMatch(/session_data/);
  });

  describe('refuses', () => {
    it('an email outside ADMIN_EMAILS: no code is sent and no account can be created', async () => {
      expect(await requestCode(OUTSIDER)).toBeUndefined();
      expect(sent).toHaveLength(0);

      const result = await signIn('123456', OUTSIDER);
      expect(result.ok).toBe(false);
      expect(db.user).toHaveLength(0);
      expect(db.session).toHaveLength(0);
    });

    it('an expired code', async () => {
      const code = (await requestCode()) ?? '';
      advance(minutes(OTP_EXPIRY_MINUTES) + 1000);
      expect(await signIn(code)).toMatchObject({ ok: false, reason: 'expired_code' });
    });

    it('accepts a code just before it expires', async () => {
      const code = (await requestCode()) ?? '';
      advance(minutes(OTP_EXPIRY_MINUTES) - 1000);
      expect((await signIn(code)).ok).toBe(true);
    });

    it('a code used twice', async () => {
      const code = (await requestCode()) ?? '';
      expect((await signIn(code)).ok).toBe(true);
      expect(await signIn(code)).toMatchObject({ ok: false, reason: 'invalid_code' });
    });

    it(`the right code after ${OTP_MAX_ATTEMPTS} wrong attempts`, async () => {
      const code = (await requestCode()) ?? '';
      for (let i = 0; i < OTP_MAX_ATTEMPTS; i++) {
        expect(await signIn(wrongCode(code))).toMatchObject({ ok: false, reason: 'invalid_code' });
      }
      expect(await signIn(code)).toMatchObject({ ok: false, reason: 'too_many_attempts' });
    });

    it(`still accepts the right code after ${OTP_MAX_ATTEMPTS - 1} wrong attempts`, async () => {
      const code = (await requestCode()) ?? '';
      for (let i = 0; i < OTP_MAX_ATTEMPTS - 1; i++) await signIn(wrongCode(code));
      expect((await signIn(code)).ok).toBe(true);
    });

    it('an older code once a newer one was requested', async () => {
      const first = (await requestCode()) ?? '';
      const second = (await requestCode()) ?? '';
      if (first === second) return; // 1-in-a-million collision
      expect((await signIn(first)).ok).toBe(false);
      expect((await signIn(second)).ok).toBe(true);
    });
  });
});

describe('admin session', () => {
  async function signedInHeaders() {
    const result = await signIn((await requestCode()) ?? '');
    if (!result.ok) throw result.error;
    return cookieHeader(result.setCookie);
  }

  it('is null without a cookie, and with a forged one', async () => {
    expect(await resolveAdminSession(auth, new Headers(), adminEmails)).toBeNull();
    const forged = new Headers({ cookie: `${COOKIE}=forged.value` });
    expect(await resolveAdminSession(auth, forged, adminEmails)).toBeNull();
  });

  it('lasts 12 hours from sign-in and is never extended by use', async () => {
    const headers = await signedInHeaders();
    const expiresAt = (db.session[0]?.expiresAt as Date).getTime();
    expect(expiresAt).toBe(Date.now() + SESSION_TTL_SECONDS * 1000);

    for (let hour = 1; hour < 12; hour++) {
      advance(minutes(60));
      expect(await resolveAdminSession(auth, headers, adminEmails)).not.toBeNull();
    }
    expect((db.session[0]?.expiresAt as Date).getTime()).toBe(expiresAt);

    advance(minutes(60) + 1000);
    expect(await resolveAdminSession(auth, headers, adminEmails)).toBeNull();
  });

  it('ends immediately when the email leaves ADMIN_EMAILS', async () => {
    const headers = await signedInHeaders();
    expect(await resolveAdminSession(auth, headers, adminEmails)).not.toBeNull();
    expect(await resolveAdminSession(auth, headers, ['other@test.local'])).toBeNull();
  });

  it('ends on sign-out: the session row is deleted', async () => {
    const headers = await signedInHeaders();
    await auth.api.signOut({ headers });
    expect(db.session).toHaveLength(0);
    expect(await resolveAdminSession(auth, headers, adminEmails)).toBeNull();
  });

  it('reads the session row on every check (deleting it ends the session)', async () => {
    const headers = await signedInHeaders();
    db.session.length = 0;
    expect(await resolveAdminSession(auth, headers, adminEmails)).toBeNull();
  });
});
