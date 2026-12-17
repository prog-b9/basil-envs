'use server';

import { headers } from 'next/headers';

import { redirect } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';
import { fail, ok, type ActionResult } from '@/lib/action-result';
import { logAudit } from '@/lib/audit';
import { isAdminEmail } from '@/lib/auth/admin-emails';
import { getAuth } from '@/lib/auth/auth';
import { getAuthEnv } from '@/lib/auth/auth-env';
import { LOGIN_PATH } from '@/lib/auth/constants';
import { otpFailureReason } from '@/lib/auth/otp-errors';
import { gateOtpRequest } from '@/lib/auth/otp-request-limit';
import { auditOtpRequestStore } from '@/lib/auth/otp-request-store';
import { safeNextPath } from '@/lib/auth/safe-redirect';
import { withOtpLocale } from '@/lib/auth/send-otp';
import { deleteSession, verifySession } from '@/lib/auth/session';
import { getClientIp } from '@/lib/request';
import { requestOtpActionSchema, verifyOtpActionSchema } from '@/lib/validations/auth';
import { zodFieldErrors } from '@/lib/validations/utils';

const LOGIN_FAILED_ACTION = 'auth.login_failed';

/**
 * Step 1: send a sign-in code. Order matters: the request limit first (for every address),
 * then the allowlist, then delivery. Every request is audit-logged; the code never is.
 */
export async function requestOtpAction(input: unknown): Promise<ActionResult> {
  const parsed = requestOtpActionSchema.safeParse(input);
  if (!parsed.success) return fail('validation', zodFieldErrors(parsed.error));

  const { email, locale } = parsed.data;
  const ip = await getClientIp();

  let gate: Awaited<ReturnType<typeof gateOtpRequest>>;
  try {
    const { adminEmails } = getAuthEnv();
    gate = await gateOtpRequest({ email, ip, adminEmails, store: auditOtpRequestStore });
  } catch (error) {
    console.error('[auth] checking a sign-in code request failed', error);
    return fail('unknown');
  }
  if (gate.status === 'rate_limited') {
    return { ...fail('rateLimited'), retryAfterSeconds: gate.retryAfterSeconds };
  }
  if (gate.status === 'unauthorized') return fail('emailNotAllowed');

  try {
    const requestHeaders = await headers();
    await withOtpLocale(locale, () =>
      getAuth().api.sendVerificationOTP({
        body: { email, type: 'sign-in' },
        headers: requestHeaders,
      }),
    );
  } catch (error) {
    // Delivery or configuration failure. Log the reason, never the code or a secret.
    console.error('[auth] sending a sign-in code failed', error);
    await logAudit({ action: 'auth.otp_send_failed', entity: 'user', metadata: { email, ip } });
    return fail('otpSendFailed');
  }
  return ok(undefined);
}

/** Step 2: check the code and start a session. On success this redirects. */
export async function verifyOtpAction(input: unknown): Promise<ActionResult> {
  const parsed = verifyOtpActionSchema.safeParse(input);
  if (!parsed.success) return fail('validation', zodFieldErrors(parsed.error));

  const { email, code, locale, next } = parsed.data;
  const ip = await getClientIp();

  let userId: string;
  try {
    // Defence in depth: no code is ever issued to an outsider, so treat one as a bad code.
    if (!isAdminEmail(email, getAuthEnv().adminEmails)) {
      await logFailure(email, ip, 'invalid_code');
      return fail('otpInvalid');
    }

    const result = await getAuth().api.signInEmailOTP({
      body: { email, otp: code },
      headers: await headers(),
    });
    userId = result.user.id;
  } catch (error) {
    const reason = otpFailureReason(error);
    if (!reason) {
      console.error('[auth] verifying a sign-in code failed', error);
      return fail('unknown');
    }
    await logFailure(email, ip, reason);
    return fail(
      reason === 'expired_code'
        ? 'otpExpired'
        : reason === 'too_many_attempts'
          ? 'otpTooManyAttempts'
          : 'otpInvalid',
    );
  }

  await logAudit({ action: 'auth.login', entity: 'user', entityId: userId, metadata: { ip } });
  return redirect({ href: safeNextPath(next), locale });
}

function logFailure(email: string, ip: string, reason: string): Promise<void> {
  return logAudit({
    action: LOGIN_FAILED_ACTION,
    entity: 'user',
    metadata: { email, ip, reason },
  });
}

export async function logoutAction(localeInput: unknown): Promise<void> {
  const locale = routing.locales.find((l) => l === localeInput) ?? routing.defaultLocale;
  const session = await verifySession();

  await deleteSession();
  if (session) {
    await logAudit({ action: 'auth.logout', entity: 'user', entityId: session.userId });
  }

  redirect({ href: LOGIN_PATH, locale });
}
