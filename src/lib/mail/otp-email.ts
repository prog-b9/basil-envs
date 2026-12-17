import type { Locale } from '@/i18n/routing';

/** Every visible string in the email, already translated (`OtpEmail` namespace). */
export type OtpEmailCopy = {
  subject: string;
  preheader: string;
  heading: string;
  intro: string;
  codeLabel: string;
  validity: string;
  ignore: string;
  siteName: string;
};

/**
 * Email clients understand neither CSS variables nor `oklch()`, so neutral colors are
 * written as hex here: the one deliberate exception to "no hardcoded colors".
 */
const EMAIL_THEME = {
  foreground: '#0a0a0a',
  mutedForeground: '#737373',
  border: '#e5e5e5',
  surface: '#f5f5f5',
  background: '#ffffff',
} as const;

/** Escapes the characters that could break out of the surrounding markup. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Builds the sign-in code email: an HTML body for normal clients and a
 * plain-text part for those that refuse HTML. Tables and inline styles are
 * all Gmail and Outlook render reliably.
 */
export function buildOtpEmail(
  code: string,
  locale: Locale,
  copy: OtpEmailCopy,
): { subject: string; text: string; html: string } {
  const dir = locale === 'ar' ? 'rtl' : 'ltr';
  const align = dir === 'rtl' ? 'right' : 'left';
  const fontStack =
    locale === 'ar'
      ? "'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, Arial, sans-serif"
      : "'Segoe UI', Helvetica, Arial, sans-serif";
  const t = EMAIL_THEME;

  const text = [
    copy.heading,
    '',
    copy.intro,
    '',
    code,
    '',
    copy.validity,
    copy.ignore,
    '',
    copy.siteName,
  ].join('\n');

  const html = `<!doctype html>
<html lang="${locale}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(copy.subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:${t.surface};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(copy.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${t.surface};padding:32px 16px;">
  <tr>
    <td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" dir="${dir}" style="max-width:480px;background-color:${t.background};border:1px solid ${t.border};border-radius:16px;font-family:${fontStack};">
        <tr>
          <td style="padding:32px 32px 8px;text-align:center;">
            <span style="font-size:20px;font-weight:700;color:${t.foreground};">${escapeHtml(copy.siteName)}</span>
          </td>
        </tr>
        <tr>
          <td style="padding:8px 32px 0;text-align:${align};">
            <h1 style="margin:0 0 8px;font-size:20px;line-height:1.4;color:${t.foreground};">${escapeHtml(copy.heading)}</h1>
            <p style="margin:0;font-size:15px;line-height:1.7;color:${t.mutedForeground};">${escapeHtml(copy.intro)}</p>
          </td>
        </tr>
        <tr>
          <td style="padding:24px 32px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${t.surface};border:1px solid ${t.border};border-radius:12px;">
              <tr>
                <td align="center" style="padding:20px 16px;">
                  <div style="font-size:12px;color:${t.mutedForeground};margin-bottom:8px;">${escapeHtml(copy.codeLabel)}</div>
                  <div dir="ltr" style="font-family:'SFMono-Regular',Menlo,Consolas,monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:${t.foreground};">${escapeHtml(code)}</div>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td style="padding:0 32px 28px;text-align:${align};">
            <p style="margin:0 0 8px;font-size:14px;line-height:1.7;color:${t.foreground};">${escapeHtml(copy.validity)}</p>
            <p style="margin:0;font-size:13px;line-height:1.7;color:${t.mutedForeground};">${escapeHtml(copy.ignore)}</p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;

  return { subject: copy.subject, text, html };
}
