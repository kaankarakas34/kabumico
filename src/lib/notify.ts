// Ziyaretçiye giden bildirimler: e-posta (mailer.ts) ve izin verdiyse WhatsApp (whatsapp.ts).
// Bildirim hatası randevuyu hiçbir zaman bozmaz.
import type { Db } from './db.ts';
import { appUrl } from './google.ts';
import { sendBookingMail, smtpConfigured, type Mail } from './mailer.ts';
import { sendWhatsapp, toWhatsappNumber, whatsappConfigured } from './whatsapp.ts';
import { googleCalendarUrl, type CalendarEntry } from './calendarLinks.ts';

export type Notice = 'confirmed' | 'moved' | 'cancelled' | 'day' | 'soon';

const NOTICE = {
  confirmed: { subject: 'Randevunuz alındı', intro: (c: string) => `${c} görüşmeniz kaydedildi.` },
  moved: { subject: 'Randevunuzun saati değişti', intro: (c: string) => `${c} görüşmeniz yeni saate alındı.` },
  cancelled: { subject: 'Randevunuz iptal edildi', intro: (c: string) => `${c} görüşmeniz iptal edildi.` },
  day: { subject: 'Hatırlatma', intro: (c: string) => `${c} ile görüşmenizi hatırlatırız.` },
  soon: { subject: 'Görüşmeniz birazdan', intro: (c: string) => `${c} ile görüşmeniz yaklaşık yarım saat sonra.` },
} as const;

export const NOTICE_COLUMNS = `b.id, b.token, b.starts_at, b.ends_at, b.guest_name, b.guest_email, b.guest_phone, b.whatsapp_ok_at, b.meet_url,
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

/** Onaylı WhatsApp şablonunun {{1}}..{{5}} alanları. Alanlarda satır sonu olamaz. */
export function whatsappParams(row: any, base: string): string[] {
  const { date, clock } = when(row);
  // Form herkese açık: ad alanına yazılan bağlantı bizim numaramızdan gönderilmesin.
  const name = String(row.guest_name).replace(/\S*(:\/\/|www\.|\.[a-z]{2,}\/)\S*/gi, '').trim() || 'değerli konuğumuz';
  return [
    name,
    row.company_name,
    `${date} saat ${clock}`,
    row.meet_url || row.location_detail || 'ayrıca iletilecek',
    manageUrl(row, base) || row.company_name,
  ].map((value) => String(value).replace(/\s+/g, ' ').slice(0, 300));
}

/** İzin verilmemişse veya numara geçersizse null. İptal bildirimi şablona uymadığı için yalnızca e-postayla gider. */
export const whatsappTarget = (row: any, notice: Notice) =>
  channels.whatsappReady() && row.whatsapp_ok_at && notice !== 'cancelled' ? toWhatsappNumber(row.guest_phone) : null;

/** Testlerde gerçek ağ yerine bunlar değiştirilir. */
export const channels = {
  mailReady: smtpConfigured,
  mail: sendBookingMail,
  whatsappReady: whatsappConfigured,
  whatsapp: sendWhatsapp,
};

/** Randevu alındığında, ertelendiğinde veya iptal edildiğinde. Hangisinin gittiğini döndürür. */
export async function notifyBooking(db: Db, bookingId: number, notice: Notice, base = appUrl()) {
  const sent = { mail: false, whatsapp: false };
  try {
    const [row] = await db.query(
      `SELECT ${NOTICE_COLUMNS}
         FROM bookings b
         JOIN event_types t ON t.id = b.event_type_id
         JOIN companies co ON co.id = b.company_id
        WHERE b.id = $1`,
      [bookingId],
    );
    if (!row) return sent;
    const attempt = async (kind: keyof typeof sent, send: () => Promise<void>) => {
      try {
        await send();
        sent[kind] = true;
      } catch (error) {
        console.error(`Bildirim gönderilemedi (${kind}, randevu ${bookingId}):`, (error as Error).message);
      }
    };
    const phone = whatsappTarget(row, notice);
    await Promise.all([
      channels.mailReady() && row.guest_email ? attempt('mail', () => channels.mail(bookingMail(row, base, notice))) : null,
      phone ? attempt('whatsapp', () => channels.whatsapp(phone, whatsappParams(row, base))) : null,
    ]);
  } catch (error) {
    console.error(`Bildirim hazırlanamadı (randevu ${bookingId}):`, (error as Error).message);
  }
  return sent;
}
