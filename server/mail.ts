/**
 * Outgoing email (password reset links).
 *
 * Configure ONE of:
 *  - RESEND_API_KEY        → sends through the Resend HTTP API (works on every Railway plan)
 *  - SMTP_URL              → e.g. smtps://user:pass@smtp.gmail.com:465
 *  - SMTP_HOST (+ SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_SECURE)
 * and MAIL_FROM, e.g. "Desperate Housewives D&D <noreply@yourdomain.com>".
 *
 * Without any of these, email is disabled and admins hand out reset links instead.
 */

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

const FROM = process.env.MAIL_FROM || 'Desperate Housewives D&D <onboarding@resend.dev>';

export function mailConfigured() {
  return !!(process.env.RESEND_API_KEY || process.env.SMTP_URL || process.env.SMTP_HOST);
}

let transport: any = null;
async function smtp() {
  if (transport) return transport;
  const nodemailer = (await import('nodemailer')).default;
  transport = process.env.SMTP_URL
    ? nodemailer.createTransport(process.env.SMTP_URL)
    : nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT) || 587,
        secure: process.env.SMTP_SECURE === 'true' || process.env.SMTP_PORT === '465',
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
      });
  return transport;
}

export async function sendMail(mail: Mail): Promise<boolean> {
  try {
    if (process.env.RESEND_API_KEY) {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: FROM, to: [mail.to], subject: mail.subject, text: mail.text, html: mail.html }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!r.ok) {
        console.error('Resend error', r.status, (await r.text()).slice(0, 300));
        return false;
      }
      return true;
    }
    if (process.env.SMTP_URL || process.env.SMTP_HOST) {
      await (await smtp()).sendMail({ from: FROM, ...mail });
      return true;
    }
  } catch (e: any) {
    console.error('Email failed:', e?.message || e);
  }
  return false;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function resetEmail(to: string, name: string, link: string): Mail {
  const text = `Hi ${name},

Someone (hopefully you) asked to reset the password for your Desperate Housewives D&D account.

Choose a new password here (the link works for 1 hour):
${link}

If you didn't ask for this, you can ignore this email and your password stays the same.`;
  const html = `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;padding:24px;color:#1f1a14">
  <h2 style="font-family:Georgia,serif;color:#9a6b12;margin:0 0 16px">Desperate Housewives D&amp;D</h2>
  <p>Hi ${esc(name)},</p>
  <p>Someone (hopefully you) asked to reset the password for your account.</p>
  <p style="margin:28px 0"><a href="${esc(link)}" style="background:#d4a23a;color:#1b1408;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:600">Choose a new password</a></p>
  <p style="color:#6b6257;font-size:14px">The link works for 1 hour. If you didn't ask for this, ignore this email and your password stays the same.</p>
</div>`;
  return { to, subject: 'Reset your Desperate Housewives D&D password', text, html };
}
