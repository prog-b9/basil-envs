import 'server-only';

import { AsyncLocalStorage } from 'node:async_hooks';

import { getTranslations } from 'next-intl/server';

import { routing, type Locale } from '@/i18n/routing';
import { buildOtpEmail } from '@/lib/mail/otp-email';
import { isMailConfigured, sendMail } from '@/lib/mail/send-mail';

import { OTP_EXPIRY_MINUTES } from './constants';

import type { SendOtp } from './create-auth';

/**
 * The locale of the page that asked for the code. Server Actions can't read the `[locale]`
 * segment and Better Auth's delivery callback takes no extra arguments, so the request
 * action runs the send inside `withOtpLocale()`.
 */
const otpLocale = new AsyncLocalStorage<Locale>();

export function withOtpLocale<T>(locale: Locale, fn: () => Promise<T>): Promise<T> {
  return otpLocale.run(locale, fn);
}

/**
 * Delivers a sign-in code through SNDR, in the requesting page's language.
 *
 * In development without SNDR configured, the code is printed to the server console so
 * local sign-in needs no mail account. Production never takes that path: a missing key
 * there is an error the form reports.
 */
export const sendOtpEmail: SendOtp = async ({ email, otp }) => {
  if (!isMailConfigured() && process.env.NODE_ENV === 'development') {
    // eslint-disable-next-line no-console -- deliberate: local sign-in without a mail account
    console.info(`\n[auth] Sign-in code for ${email}: ${otp}\n`);
    return;
  }

  const locale = otpLocale.getStore() ?? routing.defaultLocale;
  const t = await getTranslations({ locale, namespace: 'auth.otpEmail' });
  const common = await getTranslations({ locale, namespace: 'common' });
  const values = { minutes: OTP_EXPIRY_MINUTES, site: common('appName') };

  const message = buildOtpEmail(otp, locale, {
    subject: t('subject', values),
    preheader: t('preheader', values),
    heading: t('heading'),
    intro: t('intro', values),
    codeLabel: t('codeLabel'),
    validity: t('validity', values),
    ignore: t('ignore'),
    siteName: values.site,
  });

  await sendMail({ to: email, ...message });
};
