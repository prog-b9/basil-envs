import { APIError } from 'better-auth/api';

/** Why a code was refused, as recorded in the audit log (`auth.login_failed` → reason). */
export type OtpFailureReason = 'invalid_code' | 'expired_code' | 'too_many_attempts';

/**
 * Maps Better Auth's email-OTP errors to our reasons. Anything else (database down,
 * misconfiguration) returns null and is treated as an unexpected error.
 */
export function otpFailureReason(error: unknown): OtpFailureReason | null {
  if (!(error instanceof APIError)) return null;
  const code: unknown = (error.body as { code?: unknown } | undefined)?.code;
  switch (code) {
    case 'INVALID_OTP':
      return 'invalid_code';
    case 'OTP_EXPIRED':
      return 'expired_code';
    case 'TOO_MANY_ATTEMPTS':
      return 'too_many_attempts';
    default:
      return null;
  }
}
