import { z } from 'zod';

import { routing } from '@/i18n/routing';
import { OTP_LENGTH } from '@/lib/auth/constants';

/** Messages are translation keys under `validation.*`. */
export const emailStepSchema = z.object({
  email: z.string().trim().toLowerCase().min(1, 'required').email('emailInvalid').max(254),
});

export const codeStepSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, 'required')
    .regex(new RegExp(`^\\d{${OTP_LENGTH}}$`), 'otpInvalid'),
});

export const requestOtpActionSchema = emailStepSchema.extend({
  locale: z.enum(routing.locales),
});

export const verifyOtpActionSchema = emailStepSchema.merge(codeStepSchema).extend({
  locale: z.enum(routing.locales),
  next: z.string().max(2048).optional(),
});

export type EmailStepInput = z.infer<typeof emailStepSchema>;
export type CodeStepInput = z.infer<typeof codeStepSchema>;
