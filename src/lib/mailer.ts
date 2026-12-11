// Ziyaretçiye e-posta. SMTP ayarlıysa kurumsal adresten (örn. randevu@kabumi.co) gider ve Google ziyaretçiye
// ayrıca davet e-postası atmaz; ayarlı değilse takvim sahibinin Gmail'i kullanılır.
import nodemailer from 'nodemailer';
import type { Db } from './db.ts';
import { sendMail, type Mail } from './google.ts';

export const smtpConfigured = () => Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);

export function smtpOptions() {
  const port = Number(process.env.SMTP_PORT || 465);
  return {
    host: process.env.SMTP_HOST || 'mail.spacemail.com',
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    auth: { user: process.env.SMTP_USER!, pass: process.env.SMTP_PASS! },
    connectionTimeout: 10_000,
    socketTimeout: 15_000,
  };
}

export async function sendBookingMail(db: Db, ownerId: number, mail: Mail) {
  if (!smtpConfigured()) return sendMail(db, ownerId, mail);
  await nodemailer.createTransport(smtpOptions()).sendMail({
    from: { name: mail.fromName || 'kabumi.co', address: process.env.SMTP_USER! },
    to: { name: '', address: mail.to },
    subject: mail.subject,
    text: mail.text,
  });
}
