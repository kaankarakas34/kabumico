// Ziyaretçiye giden bildirim e-postaları (gönderici: mailer.ts).
// Bildirim hatası randevuyu hiçbir zaman bozmaz.
import type { Db } from './db.ts';
import { appUrl, googleConfigured, MAIL_SCOPE, type Mail } from './google.ts';
import { sendBookingMail, smtpConfigured } from './mailer.ts';
import { googleCalendarUrl, type CalendarEntry } from './calendarLinks.ts';

export type Notice = 'confirmed' | 'moved' | 'cancelled' | 'day' | 'soon';

const NOTICE = {
  confirmed: { subject: 'Randevunuz alındı', intro: (c: string) => `${c} görüşmeniz kaydedildi.` },
  moved: { subject: 'Randevunuzun saati değişti', intro: (c: string) => `${c} görüşmeniz yeni saate alındı.` },
  cancelled: { subject: 'Randevunuz iptal edildi', intro: (c: string) => `${c} görüşmeniz iptal edildi.` },
  day: { subject: 'Hatırlatma', intro: (c: string) => `${c} ile görüşmenizi hatırlatırız.` },
  soon: { subject: 'Görüşmeniz birazdan', intro: (c: string) => `${c} ile görüşmeniz yaklaşık yarım saat sonra.` },
} as const;

export const NOTICE_COLUMNS = `b.id, b.token, b.starts_at, b.ends_at, b.guest_name, b.guest_email, b.meet_url,
  b.google_owner_id, t.name AS type_name, t.location_detail, co.name AS company_name, co.timezone,
  (SELECT string_agg(u.name, ', ' ORDER BY u.name) FROM booking_hosts h JOIN users u ON u.id = h.user_id
    WHERE h.booking_id = b.id) AS host_names`;

function when(row: any) {
  const start = new Date(row.starts_at);
  const timeZone = row.timezone;
  return {
    date: start.toLocaleDateString('tr-TR', { dateStyle: 'full', timeZone }),
    clock: start.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone }),
    timeZone,
  };
}

const entry = (row: any): CalendarEntry => ({ ...row, title: `${row.company_name}: ${row.type_name}` });
// Yerel adres karşı tarafta açılmaz; yalnızca gerçek (https) adres varsa link konur.
const manageUrl = (row: any, base: string) => (base.startsWith('https://') ? `${base}/randevu/${row.token}` : '');

export function bookingMail(row: any, base: string, notice: Notice): Mail {
  const { date, clock, timeZone } = when(row);
  const lines = [
    `Merhaba ${row.guest_name},`,
    '',
    NOTICE[notice].intro(row.company_name),
    '',
    row.type_name,
    `${date}, saat ${clock} (${timeZone})`,
  ];
  if (row.host_names) lines.push(`Görüşeceğiniz kişi: ${row.host_names}`);
  if (notice === 'cancelled') {
    lines.push('', row.company_name);
    return mailFor(row, notice, date, clock, lines);
  }
  if (row.meet_url) lines.push('', 'Görüşme saatinde bu linkten katılacaksınız (Google Meet):', row.meet_url);
  else if (row.location_detail) lines.push('', row.location_detail);
  if (notice === 'confirmed' || notice === 'moved') {
    lines.push('', "Google Takvim'e ekleyin:", googleCalendarUrl(entry(row)));
    if (manageUrl(row, base)) lines.push('', 'Apple Takvim, Outlook ve diğer takvimler için:', `${manageUrl(row, base)}/ics`);
  }
  if (manageUrl(row, base)) lines.push('', 'Ertelemek veya iptal etmek için:', manageUrl(row, base));
  lines.push('', row.company_name);
  return mailFor(row, notice, date, clock, lines);
}

const mailFor = (row: any, notice: Notice, date: string, clock: string, lines: string[]): Mail => ({
  to: row.guest_email,
  fromName: row.company_name,
  subject: `${NOTICE[notice].subject}: ${row.company_name}, ${date} ${clock}`,
  text: lines.join('\n'),
});

/** Testlerde gerçek ağ yerine bunlar değiştirilir. */
export const channels = {
  mailReady: () => smtpConfigured() || googleConfigured(),
  mail: sendBookingMail,
};

/** Randevu alındığında veya ertelendiğinde. E-posta gittiyse true. */
export async function notifyBooking(db: Db, bookingId: number, notice: Notice, base = appUrl()): Promise<boolean> {
  try {
    const [row] = await db.query(
      `SELECT ${NOTICE_COLUMNS}, c.scopes, c.broken
         FROM bookings b
         JOIN event_types t ON t.id = b.event_type_id
         JOIN companies co ON co.id = b.company_id
         LEFT JOIN calendar_connections c ON c.user_id = b.google_owner_id
        WHERE b.id = $1`,
      [bookingId],
    );
    if (!channels.mailReady() || !row?.guest_email) return false;
    // SMTP yoksa takvim sahibinin Gmail izni gerekir; iptal e-postasını o durumda Google kendisi atar.
    if (!smtpConfigured() && (notice === 'cancelled' || row.broken || !row.scopes?.includes(MAIL_SCOPE))) return false;
    await channels.mail(db, row.google_owner_id, bookingMail(row, base, notice));
    return true;
  } catch (error) {
    console.error(`E-posta gönderilemedi (randevu ${bookingId}):`, (error as Error).message);
    return false;
  }
}
