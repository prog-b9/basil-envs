import 'server-only';

import { drizzleAdapter } from 'better-auth/adapters/drizzle';

import { getDb } from '@/db';
import { authAccounts, authSessions, authUsers, authVerifications } from '@/db/schema';

import { getAuthEnv } from './auth-env';
import { SESSION_COOKIE, SESSION_COOKIE_OPTIONS } from './constants';
import { createAuth, type Auth } from './create-auth';
import { sendOtpEmail } from './send-otp';

let instance: Auth | undefined;

/**
 * The app's Better Auth instance, built on first use: `next build` imports this module with
 * no auth environment, and validating at import time would fail every build.
 */
export function getAuth(): Auth {
  if (instance) return instance;

  const env = getAuthEnv();
  instance = createAuth({
    database: drizzleAdapter(getDb(), {
      provider: 'pg',
      schema: {
        user: authUsers,
        session: authSessions,
        account: authAccounts,
        verification: authVerifications,
      },
    }),
    secret: env.secret,
    baseURL: env.baseURL,
    adminEmails: env.adminEmails,
    sendOtp: sendOtpEmail,
    cookie: { name: SESSION_COOKIE, secure: SESSION_COOKIE_OPTIONS.secure },
  });
  return instance;
}
