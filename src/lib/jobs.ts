// Arka plan işleri: Google ile eşitleme ve ziyaretçiye hatırlatma e-postası.
// Sürekli açık sunucuda src/instrumentation.ts başlatır; Vercel'de /api/cron adresi tetikler.
import { getDb, type Db } from './db.ts';
import { deliverWebhooks, queueWebhook } from './webhooks.ts';
import { appUrl, getEvent, googleConfigured, MAIL_SCOPE, type Mail, type RemoteEvent } from './google.ts';
import { bookingMail, NOTICE_COLUMNS, notifyBooking } from './notify.ts';
import { sendBookingMail, smtpConfigured } from './mailer.ts';

const HOUR = 3_600_000;

/**
 * Google'da silinen randevu iptal edilir, taşınan randevunun saati güncellenir.
 * Yalnızca etkinliğin yazıldığı Google hesabı hâlâ bağlıysa bakılır: başka hesap bağlanmışsa
 * "bulunamadı" cevabı randevunun silindiği anlamına gelmez.
 */
export async function syncBookings(db: Db, fetchEvent: (ownerId: number, eventId: string) => Promise<RemoteEvent>) {
  const rows = await db.query(
    `SELECT b.id, b.starts_at, b.ends_at, b.meet_url, b.google_event_id, b.google_owner_id
       FROM bookings b
       JOIN calendar_connections c ON c.user_id = b.google_owner_id AND c.google_email = b.google_account AND NOT c.broken
      WHERE b.status = 'confirmed' AND b.google_event_id IS NOT NULL AND b.ends_at > now()
        AND (b.moved_at IS NULL OR b.moved_at < now() - interval '2 minutes')
      ORDER BY b.starts_at LIMIT 500`,
  );
  let changed = 0;
  for (const row of rows) {
    let event: RemoteEvent;
    try {
      event = await fetchEvent(row.google_owner_id, row.google_event_id);
    } catch (error) {
      console.error(`Eşitlenemedi (randevu ${row.id}):`, (error as Error).message);
      continue;
    }
    if (event === 'skip') continue;
    if (event === null) {
      await db.tx(async (query) => {
        await query(`UPDATE bookings SET status = 'cancelled' WHERE id = $1`, [row.id]);
        await query('UPDATE booking_hosts SET active = false WHERE booking_id = $1', [row.id]);
        await queueWebhook(query, row.id, 'booking.cancelled');
      });
      // Google davet atmıyorsa takvimden silinen randevuyu ziyaretçiye biz haber veririz.
      if (smtpConfigured()) await notifyBooking(db, row.id, 'cancelled');
      changed++;
      continue;
    }
    if (event.meetUrl && !row.meet_url) {
      await db.query('UPDATE bookings SET meet_url = $1 WHERE id = $2', [event.meetUrl, row.id]);
    }
    const { start, end } = event;
    if (start === new Date(row.starts_at).getTime() && end === new Date(row.ends_at).getTime()) continue;
    const move = (keepBlock: boolean) =>
      db.tx(async (query) => {
        await query(
          'UPDATE bookings SET starts_at = $1, ends_at = $2, reminded_day_at = NULL, reminded_hour_at = NULL WHERE id = $3',
          [new Date(start), new Date(end), row.id],
        );
        if (keepBlock) {
          await query('UPDATE booking_hosts SET during = tstzrange($1,$2) WHERE booking_id = $3', [new Date(start), new Date(end), row.id]);
        } else {
          // Google'da başka bir randevunun üstüne taşınmış. Saat Google'dan zaten dolu görünür.
          await query('UPDATE booking_hosts SET active = false WHERE booking_id = $1', [row.id]);
        }
        await queueWebhook(query, row.id, 'booking.rescheduled');
      });
    try {
      await move(true);
    } catch (error) {
      if ((error as { code?: string }).code !== '23P01') throw error;
      await move(false);
    }
    if (smtpConfigured()) await notifyBooking(db, row.id, 'moved');
    changed++;
  }
  return changed;
}

// Randevu o hatırlatma aralığının içinde alındıysa onay yeni gitmiştir; hatırlatma atlanır.
// (reminded_hour_at sütunu artık yarım saat önceki hatırlatmayı tutar.)
const REMINDERS = [
  { column: 'reminded_day_at', notice: 'day', before: 24 * HOUR, notUnder: 2 * HOUR },
  { column: 'reminded_hour_at', notice: 'soon', before: HOUR / 2, notUnder: 0 },
] as const;

/** Görüşmeden 1 gün ve yarım saat önce ziyaretçiye e-posta. */
export async function sendReminders(
  db: Db,
  send: (ownerId: number, mail: Mail) => Promise<void>,
  now = Date.now(),
  base = appUrl(),
) {
  let sent = 0;
  for (const { column, notice, before, notUnder } of REMINDERS) {
    const rows = await db.query(
      `SELECT ${NOTICE_COLUMNS}
         FROM bookings b
         JOIN event_types t ON t.id = b.event_type_id
         JOIN companies co ON co.id = b.company_id
         LEFT JOIN calendar_connections c ON c.user_id = b.google_owner_id AND NOT c.broken
          AND position($4 in c.scopes) > 0
        WHERE ($5::boolean OR c.user_id IS NOT NULL) AND b.status = 'confirmed' AND b.guest_email <> '' AND b.${column} IS NULL
          AND b.starts_at > $1 AND b.starts_at <= $2
          AND b.created_at <= b.starts_at - make_interval(secs => $3)`,
      [new Date(now + notUnder), new Date(now + before), before / 1000, MAIL_SCOPE, smtpConfigured()],
    );
    for (const row of rows) {
      // Önce işaretlenir: iki çalışma üst üste binse de e-posta bir kez gider.
      const [claimed] = await db.query(
        `UPDATE bookings SET ${column} = now() WHERE id = $1 AND ${column} IS NULL RETURNING id`,
        [row.id],
      );
      if (!claimed) continue;
      try {
        await send(row.google_owner_id, bookingMail(row, base, notice));
        sent++;
      } catch (error) {
        console.error(`Hatırlatma gönderilemedi (randevu ${row.id}):`, (error as Error).message);
        await db.query(`UPDATE bookings SET ${column} = NULL WHERE id = $1`, [row.id]);
      }
    }
  }
  return sent;
}

const store = globalThis as unknown as { __jobs?: ReturnType<typeof setInterval>; __jobsBusy?: boolean };

/** Eşitleme ve hatırlatmaları bir kez çalıştırır. Zaten çalışıyorsa veya Google ayarlı değilse atlar. */
export async function runJobs() {
  if (store.__jobsBusy) return { skipped: true };
  store.__jobsBusy = true;
  try {
    const db = await getDb();
    // Webhook'lar Google'a bağlı değildir; Google kapalı olsa da bekleyenler gider.
    const webhooks = await deliverWebhooks(db);
    if (!googleConfigured() && !smtpConfigured()) return { skipped: true, webhooks };
    const changed = googleConfigured() ? await syncBookings(db, (ownerId, eventId) => getEvent(db, ownerId, eventId)) : 0;
    const sent = await sendReminders(db, (ownerId, mail) => sendBookingMail(db, ownerId, mail));
    return { skipped: false, changed, sent, webhooks };
  } finally {
    store.__jobsBusy = false;
  }
}

async function tick() {
  try {
    await runJobs();
  } catch (error) {
    console.error('Arka plan işi başarısız:', (error as Error).message);
  }
}

export function startJobs() {
  if (store.__jobs) return;
  store.__jobs = setInterval(tick, 2 * 60_000);
  store.__jobs.unref?.();
}
