import { describe, expect, it } from 'vitest';

import { requestOtpActionSchema, verifyOtpActionSchema } from '../auth';
import { zodFieldErrors } from '../utils';

describe('requestOtpActionSchema', () => {
  it('normalizes email', () => {
    const parsed = requestOtpActionSchema.parse({ email: '  Admin@Example.COM ', locale: 'ar' });
    expect(parsed.email).toBe('admin@example.com');
  });

  it('returns translation keys as field errors', () => {
    const result = requestOtpActionSchema.safeParse({ email: 'nope', locale: 'ar' });
    expect(result.success).toBe(false);
    if (!result.success) expect(zodFieldErrors(result.error)).toEqual({ email: 'emailInvalid' });
  });

  it('rejects unknown locales', () => {
    expect(requestOtpActionSchema.safeParse({ email: 'a@b.co', locale: 'fr' }).success).toBe(false);
  });
});

describe('verifyOtpActionSchema', () => {
  const base = { email: 'a@b.co', locale: 'en' };

  it('accepts exactly six digits', () => {
    expect(verifyOtpActionSchema.safeParse({ ...base, code: ' 012345 ' }).success).toBe(true);
  });

  it.each(['12345', '1234567', '12345a', '١٢٣٤٥٦', ''])('rejects %j', (code) => {
    const result = verifyOtpActionSchema.safeParse({ ...base, code });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(zodFieldErrors(result.error).code).toBe(code ? 'otpInvalid' : 'required');
    }
  });
});
