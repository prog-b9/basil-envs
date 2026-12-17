import { betterAuth, type DBAdapterInstance } from 'better-auth';
import { APIError } from 'better-auth/api';
import { nextCookies } from 'better-auth/next-js';
import { emailOTP } from 'better-auth/plugins/email-otp';

import { isAdminEmail } from './admin-emails';
import { OTP_EXPIRY_MINUTES, OTP_LENGTH, OTP_MAX_ATTEMPTS, SESSION_TTL_SECONDS } from './constants';

export type SendOtp = (message: { email: string; otp: string }) => Promise<void>;

export type CreateAuthOptions = {
  /** `drizzleAdapter(...)` in the app, `memoryAdapter(...)` in tests. */
  database: DBAdapterInstance;
  secret: string;
  baseURL: string;
  adminEmails: readonly string[];
  sendOtp: SendOtp;
  /** Session cookie name and whether it's `Secure` (production: `__Host-…` + Secure). */
  cookie: { name: string; secure: boolean };
};

/**
 * Builds the Better Auth instance. A factory (not a module singleton) so tests can run
 * the real configuration against an in-memory database; the app's instance is in `auth.ts`.
 *
 * Email OTP is the only way in. The allowlist is enforced three times: the request action
 * never asks for a code for an outsider, `sendVerificationOTP` refuses to deliver one, and
 * the user-create hook refuses to make an account — so even a direct call to the endpoint
 * cannot mint a session for an address outside ADMIN_EMAILS.
 */
export function createAuth(options: CreateAuthOptions) {
  const cookieAttributes = {
    httpOnly: true,
    secure: options.cookie.secure,
    sameSite: 'strict',
    path: '/',
  } as const;

  return betterAuth({
    appName: 'Env Vault',
    baseURL: options.baseURL,
    secret: options.secret,
    database: options.database,
    telemetry: { enabled: false },

    // Every flow goes through Server Actions calling `auth.api` directly; there is no HTTP
    // handler for Better Auth's IP limiter to see. Limits live in `otp-request-limit.ts`.
    rateLimit: { enabled: false },

    session: {
      // Fixed 12 hours from sign-in: never extended, never cached in a cookie — every check
      // reads the session row.
      expiresIn: SESSION_TTL_SECONDS,
      updateAge: SESSION_TTL_SECONDS,
      disableSessionRefresh: true,
      cookieCache: { enabled: false },
    },

    advanced: {
      // Better Auth would prefix `__Secure-`; we name the cookie `__Host-…` ourselves, which
      // also requires Secure, Path=/ and no Domain.
      useSecureCookies: false,
      defaultCookieAttributes: cookieAttributes,
      cookies: {
        session_token: { name: options.cookie.name, attributes: cookieAttributes },
      },
    },

    databaseHooks: {
      user: {
        create: {
          before: (user) => {
            if (!isAdminEmail(user.email, options.adminEmails)) {
              return Promise.reject(new APIError('FORBIDDEN'));
            }
            return Promise.resolve({ data: user });
          },
        },
      },
    },

    plugins: [
      emailOTP({
        otpLength: OTP_LENGTH,
        expiresIn: OTP_EXPIRY_MINUTES * 60,
        allowedAttempts: OTP_MAX_ATTEMPTS,
        // A leaked verifications table must not hand out live codes.
        storeOTP: 'hashed',
        sendVerificationOTP: async ({ email, otp, type }) => {
          if (type !== 'sign-in') return;
          if (!isAdminEmail(email, options.adminEmails)) return;
          await options.sendOtp({ email, otp });
        },
      }),
      // Must stay last: copies Better Auth's Set-Cookie headers onto the Server Action response.
      nextCookies(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
