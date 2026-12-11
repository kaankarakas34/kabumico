// Ziyaretçi e-postaları yalnızca kurumsal posta kutusundan (SMTP) gider. Takvim sahibinin kişisel Gmail'i
// hiçbir zaman gönderici olarak kullanılmaz; şifre ayarlı değilse e-posta gönderilmez.
import nodemailer from 'nodemailer';

export type Mail = { to: string; subject: string; text: string; fromName?: string };

const smtpUser = () => process.env.SMTP_USER || 'randevu@kabumi.co';
export const smtpConfigured = () => Boolean(process.env.SMTP_PASS);

export function smtpOptions() {
  const port = Number(process.env.SMTP_PORT || 465);
  return {
    host: process.env.SMTP_HOST || 'mail.spacemail.com',
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    auth: { user: smtpUser(), pass: process.env.SMTP_PASS! },
    connectionTimeout: 10_000,
    socketTimeout: 15_000,
  };
}

export async function sendBookingMail(mail: Mail) {
  await nodemailer.createTransport(smtpOptions()).sendMail({
    from: { name: mail.fromName || 'kabumi.co', address: smtpUser() },
    to: { name: '', address: mail.to },
    subject: mail.subject,
    text: mail.text,
  });
}
