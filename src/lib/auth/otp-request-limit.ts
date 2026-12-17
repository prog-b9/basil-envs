import { isAdminEmail, normalizeEmail } from './admin-emails';
import {
  OTP_REQUEST_WINDOW_MINUTES,
  OTP_REQUESTS_PER_EMAIL,
  OTP_REQUESTS_PER_IP,
} from './constants';

export const OTP_REQUESTED_ACTION = 'auth.otp_requested';

/** What happened to one code request. Recorded (without the code) in the audit log. */
export type OtpRequestOutcome = 'allowed' | 'unauthorized' | 'rate_limited';

export type OtpRequestRecord = { email: string; ip: string; at: Date; outcome: OtpRequestOutcome };

/** One locked unit of work: counting and recording happen under the same lock. */
export type OtpRequestTx = {
  /**
   * Requests after `since` that count toward the limit (every outcome but `rate_limited`):
   * this email's request times, oldest first, and how many came from this IP.
   */
  recent(email: string, ip: string, since: Date): Promise<{ byEmail: Date[]; byIp: number }>;
  record(entry: OtpRequestRecord): Promise<void>;
};

/** Where requests are counted: the audit log in the app, an array in the tests. */
export type OtpRequestStore = {
  /** Runs `fn` while no other request for this email can count or record. */
  locked<T>(email: string, fn: (tx: OtpRequestTx) => Promise<T>): Promise<T>;
};

export type OtpRequestGate =
  | { status: 'allowed' }
  | { status: 'unauthorized' }
  | { status: 'rate_limited'; retryAfterSeconds: number };

const WINDOW_MS = OTP_REQUEST_WINDOW_MINUTES * 60_000;

/**
 * Decides whether a sign-in code may be sent, and records the request.
 *
 * The limit is checked first, and counts every address the same way, allowed or not, so
 * "not authorized" can't be used to probe addresses faster than the limit allows, and the
 * limit itself never reveals which address is the admin's. Requests refused by the limit
 * are recorded for the audit trail but don't count, so hammering doesn't extend the block.
 */
export async function gateOtpRequest(input: {
  email: string;
  ip: string;
  adminEmails: readonly string[];
  store: OtpRequestStore;
  now?: Date;
}): Promise<OtpRequestGate> {
  const email = normalizeEmail(input.email);
  const now = input.now ?? new Date();
  // A request exactly one window old no longer counts.
  const windowStart = new Date(now.getTime() - WINDOW_MS);

  return input.store.locked(email, async (tx) => {
    const { byEmail, byIp } = await tx.recent(email, input.ip, windowStart);

    if (byEmail.length >= OTP_REQUESTS_PER_EMAIL || byIp >= OTP_REQUESTS_PER_IP) {
      await tx.record({ email, ip: input.ip, at: now, outcome: 'rate_limited' });
      // By email: when its oldest counted request leaves the window. By IP only: a full window.
      const oldest = byEmail.length >= OTP_REQUESTS_PER_EMAIL ? byEmail[0] : undefined;
      const reopensAt = oldest ? oldest.getTime() + WINDOW_MS : now.getTime() + WINDOW_MS;
      return {
        status: 'rate_limited',
        retryAfterSeconds: Math.max(1, Math.ceil((reopensAt - now.getTime()) / 1000)),
      };
    }

    const outcome = isAdminEmail(email, input.adminEmails) ? 'allowed' : 'unauthorized';
    await tx.record({ email, ip: input.ip, at: now, outcome });
    return { status: outcome };
  });
}
