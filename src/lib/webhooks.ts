// Şirketin kendi sistemine giden bildirimler (tek yönlü). Randevu alındığında, ertelendiğinde veya
// iptal edildiğinde olay önce webhook_events tablosuna, randevuyla aynı işlemde yazılır; gönderim
// ayrıdır ve başarısız olursa yeniden denenir. Böylece alıcı kapalıyken olay kaybolmaz.
import { createHmac, randomBytes } from 'node:crypto';
import type { Db, Query } from './db.ts';
import { InputError } from './admin.ts';
import { decrypt, encrypt } from './crypto.ts';

export type WebhookKind = 'booking.created' | 'booking.rescheduled' | 'booking.cancelled';

/** Başarısız denemeler arası bekleme (dakika). Hepsi biterse olay "başarısız" kalır, panelden yeniden denenir. */
const BACKOFF_MIN = [1, 5, 30, 120, 360];
const MAX_ATTEMPTS = BACKOFF_MIN.length + 1;
const LEASE_MS = 2 * 60_000;
const BATCH = 20;

/** Adres https olmalı ve gerçek bir alan adına çıkmalı. Yerel adresler yalnızca geliştirmede serbest. */
export function checkWebhookUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new InputError('Webhook adresi geçersiz.');
  }
  if (url.username || url.password) throw new InputError('Adreste kullanıcı adı veya şifre olamaz.');
  const dev = process.env.NODE_ENV !== 'production';
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (dev && local) {
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new InputError('Webhook adresi geçersiz.');
    return url.toString();
  }
  if (url.protocol !== 'https:') throw new InputError('Webhook adresi https ile başlamalı.');
  const host = url.hostname;
  const literalIp = host.startsWith('[') || /^[\d.]+$/.test(host);
  if (literalIp || !host.includes('.') || /\.(local|internal|localdomain|lan)$/i.test(host)) {
    throw new InputError('Webhook adresi herkese açık bir alan adı olmalı.');
  }
  return url.toString();
}

/** Yetki denetimi çağırana aittir (yalnızca süper admin). Boş adres bağlantıyı kapatır. */
export async function saveWebhook(db: Db, companyId: number, rawUrl: string) {
  if (!rawUrl.trim()) {
    await db.query(`UPDATE companies SET webhook_url = '', webhook_secret = '' WHERE id = $1`, [companyId]);
    return;
  }
  const url = checkWebhookUrl(rawUrl);
  const [company] = await db.query('SELECT webhook_secret FROM companies WHERE id = $1', [companyId]);
  if (!company) throw new InputError('Şirket bulunamadı.');
  // Anahtar yalnızca ilk kayıtta üretilir; adres değişince alıcının anahtarı bozulmaz.
  const secret = company.webhook_secret || encrypt(randomBytes(32).toString('hex'));
  await db.query('UPDATE companies SET webhook_url = $1, webhook_secret = $2 WHERE id = $3', [url, secret, companyId]);
}

export async function rotateWebhookSecret(db: Db, companyId: number) {
  await db.query(`UPDATE companies SET webhook_secret = $1 WHERE id = $2 AND webhook_url <> ''`, [
    encrypt(randomBytes(32).toString('hex')),
    companyId,
  ]);
}

export const readWebhookSecret = (sealed: string) => (sealed ? decrypt(sealed) : '');

/** Randevuyla aynı işlemde çağrılır. Şirketin webhook'u yoksa hiçbir şey yazmaz. */
export async function queueWebhook(query: Query, bookingId: number, kind: WebhookKind) {
  await query(
    `INSERT INTO webhook_events (company_id, booking_id, kind)
     SELECT b.company_id, b.id, $2 FROM bookings b JOIN companies c ON c.id = b.company_id
      WHERE b.id = $1 AND c.webhook_url <> ''`,
    [bookingId, kind],
  );
}

type Row = Record<string, any>;

/** Gönderim anındaki randevu durumu. Randevunun gizli yönetim linki (token) hiçbir zaman eklenmez. */
export async function bookingPayload(db: Db, bookingId: number) {
  const [b] = await db.query<Row>(
    `SELECT b.id, b.status, b.starts_at, b.ends_at, b.guest_name, b.guest_email, b.guest_note, b.answers, b.meet_url,
            b.consent_at, b.created_at, t.id AS type_id, t.name AS type_name, t.duration_min, t.location_kind,
            t.location_detail, co.slug AS company_slug, co.name AS company_name, co.timezone,
            k.first_name, k.last_name, k.phone, k.organization
       FROM bookings b
       JOIN event_types t ON t.id = b.event_type_id
       JOIN companies co ON co.id = b.company_id
       LEFT JOIN contacts k ON k.id = b.contact_id
      WHERE b.id = $1`,
    [bookingId],
  );
  if (!b) return null;
  const hosts = await db.query<Row>(
    `SELECT u.name, u.email FROM booking_hosts h JOIN users u ON u.id = h.user_id WHERE h.booking_id = $1 ORDER BY u.name`,
    [bookingId],
  );
  return {
    company: { slug: b.company_slug, name: b.company_name },
    booking: {
      id: b.id,
      status: b.status,
      starts_at: new Date(b.starts_at).toISOString(),
      ends_at: new Date(b.ends_at).toISOString(),
      timezone: b.timezone,
      created_at: new Date(b.created_at).toISOString(),
      type: { id: b.type_id, name: b.type_name, duration_min: b.duration_min },
      location: { kind: b.location_kind, detail: b.location_detail, meet_url: b.meet_url },
      guest: {
        name: b.guest_name,
        first_name: b.first_name ?? b.guest_name,
        last_name: b.last_name ?? '',
        email: b.guest_email,
        phone: b.phone ?? '',
        organization: b.organization ?? '',
        note: b.guest_note,
      },
      answers: b.answers,
      marketing_consent: Boolean(b.consent_at),
      hosts,
    },
  };
}

/** İmza: HMAC-SHA256(anahtar, `${zaman}.${gövde}`). Alıcı zamanı da denetleyerek eski istekleri reddedebilir. */
export const signBody = (secret: string, timestamp: string, body: string) =>
  'sha256=' + createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');

export type Post = (url: string, headers: Record<string, string>, body: string) => Promise<number>;

const httpPost: Post = async (url, headers, body) => {
  // Yönlendirme izlenmez: kayıtlı adres dışına istek gitmesin.
  const response = await fetch(url, { method: 'POST', headers, body, redirect: 'manual', signal: AbortSignal.timeout(8000) });
  return response.status;
};

/** Testlerde gerçek ağ yerine bu değiştirilir. */
export const transport = { post: httpPost };

async function send(
  company: { webhook_url: string; webhook_secret: string },
  eventId: number | string,
  kind: string,
  data: object,
  post: Post,
  now: number,
) {
  const body = JSON.stringify({ id: String(eventId), event: kind, sent_at: new Date(now).toISOString(), ...data });
  const timestamp = String(Math.floor(now / 1000));
  const status = await post(
    company.webhook_url,
    {
      'content-type': 'application/json',
      'user-agent': 'kabumi-webhook/1',
      'x-kabumi-event': kind,
      'x-kabumi-delivery': String(eventId),
      'x-kabumi-timestamp': timestamp,
      'x-kabumi-signature': signBody(readWebhookSecret(company.webhook_secret), timestamp, body),
    },
    body,
  );
  if (status < 200 || status > 299) throw new Error(`Alıcı ${status} döndürdü.`);
}

/** Bekleyen olayları gönderir. Aynı olayı iki çalışma birden almaz; teslim en az bir kez yapılır. */
export async function deliverWebhooks(db: Db, post: Post = (...args) => transport.post(...args), now = Date.now()) {
  const due = await db.query<Row>(
    `UPDATE webhook_events SET next_at = $2 WHERE id IN (
       SELECT id FROM webhook_events WHERE delivered_at IS NULL AND failed_at IS NULL AND next_at <= $1
        ORDER BY id LIMIT ${BATCH} FOR UPDATE SKIP LOCKED)
     RETURNING id, company_id, booking_id, kind, attempts`,
    [new Date(now), new Date(now + LEASE_MS)],
  );
  let delivered = 0;
  for (const event of due.sort((a, b) => a.id - b.id)) {
    const [company] = await db.query<Row>('SELECT webhook_url, webhook_secret FROM companies WHERE id = $1', [event.company_id]);
    const attempts = event.attempts + 1;
    try {
      if (!company?.webhook_url) throw new Error('Webhook adresi tanımlı değil.');
      // Damga her olayda, durum okunmadan hemen önce alınır: alıcı sent_at ile eskiyi ayıklar,
      // yavaş bir grubun başlangıç saati yeni durumu eski göstermesin.
      const sentAt = Math.max(now, Date.now());
      const data = await bookingPayload(db, event.booking_id);
      if (!data) throw new Error('Randevu bulunamadı.');
      await send(company as any, event.id, event.kind, data, post, sentAt);
      await db.query('UPDATE webhook_events SET delivered_at = $2, attempts = $3, last_error = NULL WHERE id = $1', [event.id, new Date(now), attempts]);
      delivered++;
    } catch (error) {
      const message = String((error as Error).message).slice(0, 200);
      const last = attempts >= MAX_ATTEMPTS || !company?.webhook_url;
      await db.query(
        'UPDATE webhook_events SET attempts = $2, last_error = $3, next_at = $4, failed_at = $5 WHERE id = $1',
        [event.id, attempts, message, new Date(now + BACKOFF_MIN[Math.min(attempts - 1, BACKOFF_MIN.length - 1)] * 60_000), last ? new Date(now) : null],
      );
    }
  }
  // Teslim edilmiş kayıtlar 30 gün sonra silinir; başarısızlar incelenebilsin diye kalır.
  await db.query(`DELETE FROM webhook_events WHERE delivered_at < $1`, [new Date(now - 30 * 86_400_000)]);
  return delivered;
}

/** Randevu işleminden hemen sonra denenir; hata randevuyu bozmaz, olay yeniden denenmek üzere kalır. */
export async function flushWebhooks(db: Db) {
  try {
    await deliverWebhooks(db);
  } catch (error) {
    console.error('Webhook gönderilemedi:', (error as Error).message);
  }
}

/** Alıcıyı denemek için: gerçek bir randevu olmadan imzalı bir "ping" gönderir. */
export async function sendPing(db: Db, companyId: number, post: Post = (...args) => transport.post(...args)) {
  const [company] = await db.query<Row>('SELECT slug, name, webhook_url, webhook_secret FROM companies WHERE id = $1', [companyId]);
  if (!company?.webhook_url) throw new InputError('Önce webhook adresini kaydedin.');
  try {
    await send(company as any, `ping-${randomBytes(4).toString('hex')}`, 'ping', { company: { slug: company.slug, name: company.name } }, post, Date.now());
  } catch (error) {
    throw new InputError(`Test gönderilemedi: ${(error as Error).message}`);
  }
}

export const retryWebhook = (db: Db, companyId: number, eventId: number) =>
  db.query(
    `UPDATE webhook_events SET failed_at = NULL, attempts = 0, next_at = now() WHERE id = $1 AND company_id = $2 AND delivered_at IS NULL`,
    [eventId, companyId],
  );

export const recentWebhooks = (db: Db, companyId: number) =>
  db.query<Row>(
    `SELECT id, kind, booking_id, created_at, delivered_at, failed_at, attempts, last_error FROM webhook_events
      WHERE company_id = $1 ORDER BY id DESC LIMIT 15`,
    [companyId],
  );
