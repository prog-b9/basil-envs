import 'server-only';

import { z } from 'zod';

import { parseAdminEmails } from './admin-emails';

const optionalUrl = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z.string().url().optional(),
);

const authEnvSchema = z.object({
  BETTER_AUTH_SECRET: z
    .string({ required_error: 'BETTER_AUTH_SECRET is required' })
    .trim()
    .min(32, 'must be at least 32 characters (generate with: openssl rand -base64 48)'),
  BETTER_AUTH_URL: optionalUrl,
  VERCEL_URL: z.preprocess((value) => (value === '' ? undefined : value), z.string().optional()),
  NEXT_PUBLIC_APP_URL: z.string().url().default('http://localhost:3000'),
  ADMIN_EMAILS: z
    .string({ required_error: 'ADMIN_EMAILS is required' })
    .transform(parseAdminEmails)
    .pipe(
      z
        .array(z.string().email('holds an invalid address'))
        .min(1, 'must list at least one address'),
    ),
});

export type AuthEnv = {
  secret: string;
  baseURL: string;
  adminEmails: string[];
};

/**
 * baseURL precedence: BETTER_AUTH_URL, then the URL Vercel injects for this deployment
 * (previews get a new one each time), then NEXT_PUBLIC_APP_URL.
 */
export function resolveBaseUrl(env: {
  BETTER_AUTH_URL?: string | undefined;
  VERCEL_URL?: string | undefined;
  NEXT_PUBLIC_APP_URL: string;
}): string {
  if (env.BETTER_AUTH_URL) return env.BETTER_AUTH_URL;
  if (env.VERCEL_URL) return `https://${env.VERCEL_URL}`;
  return env.NEXT_PUBLIC_APP_URL;
}

let cached: AuthEnv | undefined;

/**
 * Validated on first use, never at import: `next build` imports every module without
 * these set. Fails with a readable message that never echoes a value.
 */
export function getAuthEnv(): AuthEnv {
  if (cached) return cached;

  const parsed = authEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  • ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid auth environment:\n${issues}`);
  }

  cached = {
    secret: parsed.data.BETTER_AUTH_SECRET,
    baseURL: resolveBaseUrl(parsed.data),
    adminEmails: parsed.data.ADMIN_EMAILS,
  };
  return cached;
}
