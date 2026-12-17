import { describe, expect, it } from 'vitest';

import {
  OTP_REQUESTS_PER_EMAIL,
  OTP_REQUESTS_PER_IP,
  OTP_REQUEST_WINDOW_MINUTES,
} from '../constants';
import { gateOtpRequest, type OtpRequestRecord, type OtpRequestStore } from '../otp-request-limit';

const ADMIN = 'admin@test.local';
const T0 = new Date('2026-12-17T09:00:00Z');
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

function memoryStore() {
  const records: OtpRequestRecord[] = [];
  const store: OtpRequestStore = {
    locked: (_email, fn) =>
      fn({
        recent: (email, ip, since) => {
          const counted = records.filter((r) => r.outcome !== 'rate_limited' && r.at > since);
          return Promise.resolve({
            byEmail: counted.filter((r) => r.email === email).map((r) => r.at),
            byIp: counted.filter((r) => r.ip === ip).length,
          });
        },
        record: (entry) => {
          records.push(entry);
          return Promise.resolve();
        },
      }),
  };
  return { store, records };
}

describe('gateOtpRequest', () => {
  const gate = (store: OtpRequestStore, email: string, now: Date, ip = '10.0.0.1') =>
    gateOtpRequest({ email, ip, adminEmails: [ADMIN], store, now });

  it(`allows ${OTP_REQUESTS_PER_EMAIL} requests per email per window, then refuses`, async () => {
    const { store, records } = memoryStore();
    for (let i = 0; i < OTP_REQUESTS_PER_EMAIL; i++) {
      expect(await gate(store, ADMIN, at(i))).toEqual({ status: 'allowed' });
    }
    const refused = await gate(store, ADMIN, at(3));
    expect(refused).toEqual({
      status: 'rate_limited',
      // The oldest request (minute 0) leaves the window at minute 10: 7 minutes from minute 3.
      retryAfterSeconds: (OTP_REQUEST_WINDOW_MINUTES - 3) * 60,
    });
    expect(records.map((r) => r.outcome)).toEqual([
      'allowed',
      'allowed',
      'allowed',
      'rate_limited',
    ]);
  });

  it('reopens as the oldest request leaves the window (sliding)', async () => {
    const { store } = memoryStore();
    for (let i = 0; i < OTP_REQUESTS_PER_EMAIL; i++) await gate(store, ADMIN, at(i));
    expect((await gate(store, ADMIN, at(9.9))).status).toBe('rate_limited');
    expect((await gate(store, ADMIN, at(10))).status).toBe('allowed');
    expect((await gate(store, ADMIN, at(10.5))).status).toBe('rate_limited');
  });

  it("doesn't let refused requests extend the block", async () => {
    const { store } = memoryStore();
    for (let i = 0; i < OTP_REQUESTS_PER_EMAIL; i++) await gate(store, ADMIN, at(0));
    for (let i = 1; i < 10; i++)
      expect((await gate(store, ADMIN, at(i))).status).toBe('rate_limited');
    expect((await gate(store, ADMIN, at(10))).status).toBe('allowed');
  });

  it('matches emails case-insensitively, for the limit and the allowlist', async () => {
    const { store } = memoryStore();
    expect((await gate(store, 'ADMIN@test.local', at(0))).status).toBe('allowed');
    await gate(store, ' Admin@Test.Local ', at(0));
    await gate(store, ADMIN, at(0));
    expect((await gate(store, 'admin@TEST.local', at(1))).status).toBe('rate_limited');
  });

  it('says "unauthorized" for an outsider, but only after the limit check', async () => {
    const { store, records } = memoryStore();
    const outsider = 'someone@else.test';
    for (let i = 0; i < OTP_REQUESTS_PER_EMAIL; i++) {
      expect(await gate(store, outsider, at(0))).toEqual({ status: 'unauthorized' });
    }
    // Same answer an admin address would get: the limit doesn't reveal who the admin is.
    expect((await gate(store, outsider, at(1))).status).toBe('rate_limited');
    expect(records.every((r) => r.email === outsider)).toBe(true);
  });

  it('keeps each email’s limit separate', async () => {
    const { store } = memoryStore();
    for (let i = 0; i < OTP_REQUESTS_PER_EMAIL; i++) await gate(store, 'a@x.test', at(0));
    expect((await gate(store, 'a@x.test', at(0))).status).toBe('rate_limited');
    expect((await gate(store, ADMIN, at(0))).status).toBe('allowed');
  });

  it(`limits one IP to ${OTP_REQUESTS_PER_IP} requests per window across emails`, async () => {
    const { store } = memoryStore();
    for (let i = 0; i < OTP_REQUESTS_PER_IP; i++) {
      expect((await gate(store, `probe${i}@x.test`, at(0), '203.0.113.9')).status).toBe(
        'unauthorized',
      );
    }
    const refused = await gate(store, ADMIN, at(1), '203.0.113.9');
    expect(refused).toEqual({
      status: 'rate_limited',
      retryAfterSeconds: OTP_REQUEST_WINDOW_MINUTES * 60,
    });
    expect((await gate(store, ADMIN, at(1), '198.51.100.1')).status).toBe('allowed');
  });
});
