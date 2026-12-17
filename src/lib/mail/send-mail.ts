import 'server-only';

import { encodeFromHeader } from './from-header';

/** SNDR's transactional send endpoint. */
const SNDR_SEND_URL = 'https://api.sndr.sh/v1/send';

/** Upper bound for one send before giving up and surfacing an error. */
const MAIL_SEND_TIMEOUT_MS = 10_000;

export type OutgoingMail = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

export class MailDeliveryError extends Error {
  override name = 'MailDeliveryError';
}

/** Whether SNDR is configured. Without it, development prints codes instead. */
export function isMailConfigured(): boolean {
  return Boolean(process.env.SNDR_API_KEY && process.env.MAIL_FROM);
}

/** Extracts SNDR's `{ error: { code, message } }` body into one line (never the API key). */
function describeSndrFailure(status: number, body: unknown): string {
  if (body && typeof body === 'object' && 'error' in body) {
    const detail = body.error;
    if (detail && typeof detail === 'object' && 'message' in detail) {
      const code = 'code' in detail ? String(detail.code) : 'unknown';
      return `SNDR ${status} ${code}: ${String(detail.message)}`;
    }
  }
  return `SNDR ${status}`;
}

/** Sends one email through SNDR. Resolves once SNDR accepted it; throws otherwise. */
export async function sendMail(mail: OutgoingMail): Promise<void> {
  const apiKey = process.env.SNDR_API_KEY;
  const mailFrom = process.env.MAIL_FROM;

  if (!apiKey || !mailFrom) {
    throw new MailDeliveryError('SNDR_API_KEY and MAIL_FROM must both be set.');
  }

  const response = await fetch(SNDR_SEND_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: encodeFromHeader(mailFrom),
      to: [mail.to],
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
    }),
    signal: AbortSignal.timeout(MAIL_SEND_TIMEOUT_MS),
  });

  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    throw new MailDeliveryError(describeSndrFailure(response.status, body));
  }
}
