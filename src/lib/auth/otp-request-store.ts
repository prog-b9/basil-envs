import 'server-only';

import { and, asc, eq, gt, sql } from 'drizzle-orm';

import { getDb } from '@/db';
import { auditLogs } from '@/db/schema';

import { OTP_REQUESTED_ACTION, type OtpRequestStore } from './otp-request-limit';

/**
 * Counts code requests from `auth.otp_requested` audit entries, so the limit survives
 * restarts and holds across serverless instances without extra infrastructure. A
 * transaction-scoped advisory lock per email stops two concurrent requests from both
 * passing the check.
 */
export const auditOtpRequestStore: OtpRequestStore = {
  locked: (email, fn) =>
    getDb().transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`otp:${email}`}))`);

      return fn({
        async recent(email, ip, since) {
          const counted = and(
            eq(auditLogs.action, OTP_REQUESTED_ACTION),
            gt(auditLogs.createdAt, since),
            sql`${auditLogs.metadata}->>'outcome' <> 'rate_limited'`,
          );
          const byEmail = await tx
            .select({ at: auditLogs.createdAt })
            .from(auditLogs)
            .where(and(counted, sql`${auditLogs.metadata}->>'email' = ${email}`))
            .orderBy(asc(auditLogs.createdAt));
          const [ipRow] = await tx
            .select({ n: sql<number>`count(*)::int` })
            .from(auditLogs)
            .where(and(counted, sql`${auditLogs.metadata}->>'ip' = ${ip}`));
          return { byEmail: byEmail.map((row) => row.at), byIp: ipRow?.n ?? 0 };
        },
        async record({ email, ip, at, outcome }) {
          await tx.insert(auditLogs).values({
            action: OTP_REQUESTED_ACTION,
            entity: 'user',
            metadata: { email, ip, outcome },
            createdAt: at,
          });
        },
      });
    }),
};
