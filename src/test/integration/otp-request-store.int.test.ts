import { describe, expect, it } from 'vitest';

import { getDb } from '@/db';
import { auditLogs } from '@/db/schema';
import { OTP_REQUESTS_PER_EMAIL } from '@/lib/auth/constants';
import { gateOtpRequest, OTP_REQUESTED_ACTION } from '@/lib/auth/otp-request-limit';
import { auditOtpRequestStore } from '@/lib/auth/otp-request-store';

const ADMIN = 'admin@test.local';

const gate = (email: string, ip = '10.0.0.1', now?: Date) =>
  gateOtpRequest({ email, ip, adminEmails: [ADMIN], store: auditOtpRequestStore, now });

describe('audit-log OTP request store (Postgres)', () => {
  it('records every request in the audit log, without any code', async () => {
    await gate(ADMIN);
    await gate('outsider@x.test');
    const rows = await getDb().select().from(auditLogs);
    expect(rows.map((r) => [r.action, r.metadata])).toEqual([
      [OTP_REQUESTED_ACTION, { email: ADMIN, ip: '10.0.0.1', outcome: 'allowed' }],
      [OTP_REQUESTED_ACTION, { email: 'outsider@x.test', ip: '10.0.0.1', outcome: 'unauthorized' }],
    ]);
  });

  it('enforces the per-email limit from the database', async () => {
    for (let i = 0; i < OTP_REQUESTS_PER_EMAIL; i++)
      expect((await gate(ADMIN)).status).toBe('allowed');
    expect((await gate(ADMIN)).status).toBe('rate_limited');
  });

  it('lets only 3 of 10 concurrent requests for one email through (advisory lock)', async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => gate(ADMIN)));
    expect(results.filter((r) => r.status === 'allowed')).toHaveLength(OTP_REQUESTS_PER_EMAIL);
  });

  it('ignores requests older than the window', async () => {
    const old = new Date(Date.now() - 11 * 60_000);
    for (let i = 0; i < OTP_REQUESTS_PER_EMAIL; i++) await gate(ADMIN, '10.0.0.1', old);
    expect((await gate(ADMIN)).status).toBe('allowed');
  });
});
