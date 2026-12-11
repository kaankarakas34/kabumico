import { flushWebhooks, queueWebhook } from './webhooks.ts';
import { renderDoc, whatsappConsent, type LegalCompany } from './privacy.ts';
import type { Db, Query } from './db.ts';
import { computeSlots, type HostSchedule, type Interval, type Slot } from './slots.ts';
import { randomToken } from './crypto.ts';
import { notifyBooking } from './notify.ts';

export class BookingError extends Error {}

/** Dış takvim işlemleri. Testlerde ve Google ayarlanmamışken boş bırakılır. */
export type CalendarPort = {
  required: boolean; // true ise takvimi bağlı olmayan kişi rezerve edilemez
  freeBusy(userId: number, from: number, to: number): Promise<Interval[]>;
  insert(ownerId: number, event: import('./google.ts').CalendarEvent): Promise<{ id: string; meetUrl: string | null }>;
  move(ownerId: number, eventId: string, start: Date, end: Date): Promise<void>;
  remove(ownerId: number, eventId: string): Promise<void>;
};

export type EventType = {
  id: number;
  company_id: number;
  name: string;
  slug: string;
  description: string;
  duration_min: number;
  buffer_min: number;
  min_notice_min: number;
  max_days: number;
  mode: 'single' | 'round_robin' | 'collective';
  location_kind: 'meet' | 'phone' | 'address';
  location_detail: string;
  active: boolean;
};

/** "Herkes birlikte" dışındaki türlerde kişiyi kimin belirleyeceği şirket ayarından gelir. */
export const effectiveMode = (mode: EventType['mode'], assignment: 'auto' | 'choose'): EventType['mode'] =>
  mode === 'collective' ? 'collective' : assignment === 'auto' ? 'round_robin' : 'single';

const DAY = 86_400_000;
/** Başlangıç saatleri en seyrek yarım saatte bir: 60 dakikalık toplantı 09:30'da da başlayabilir. */
const stepFor = (type: EventType) => Math.min(30, type.duration_min);

/** Toplantı tipine atanmış ve hâlâ şirket üyesi olan kişiler. */
export async function hostsOf(query: Query, type: EventType) {
  return query<{ id: number; name: string; email: string; slug: string; timezone: string }>(
    `SELECT u.id, u.name, u.email, u.slug, u.timezone
       FROM event_type_hosts h
       JOIN users u ON u.id = h.user_id
       JOIN memberships m ON m.user_id = u.id AND m.company_id = $2
      WHERE h.event_type_id = $1
      ORDER BY u.id`,
    [type.id, type.company_id],
  );
}

/** "Belirli kişi" tipinde linkte kişi yoksa ilk atanan kişi kullanılır. */
async function selectedHosts(query: Query, type: EventType, personId?: number) {
  const all = await hostsOf(query, type);
  if (type.mode !== 'single') return all;
  return personId ? all.filter((h) => h.id === personId) : all.slice(0, 1);
}

async function schedules(
  query: Query,
  hosts: { id: number; timezone: string }[],
  external: Map<number, Interval[]>,
  excludeBookingId?: number,
): Promise<HostSchedule[]> {
  const result: HostSchedule[] = [];
  for (const host of hosts) {
    const rules = await query('SELECT weekday, start_min, end_min FROM availability_rules WHERE user_id = $1', [host.id]);
    const off = await query('SELECT day FROM days_off WHERE user_id = $1', [host.id]);
    const own = await query(
      `SELECT lower(during) AS s, upper(during) AS e FROM booking_hosts
        WHERE user_id = $1 AND active AND upper(during) > now() - interval '1 day' AND booking_id <> $2`,
      [host.id, excludeBookingId ?? 0],
    );
    result.push({
      userId: host.id,
      timezone: host.timezone,
      rules,
      daysOff: off.map((row) => row.day),
      busy: [
        ...own.map((row) => ({ start: new Date(row.s).getTime(), end: new Date(row.e).getTime() })),
        ...(external.get(host.id) ?? []),
      ],
    });
  }
  return result;
}

/** Google'daki dolu saatler. Okunamayan kişi listeden çıkar: emin değilsek saat açmayız. */
async function externalBusy(
  db: Db,
  calendar: CalendarPort | null,
  hosts: { id: number }[],
  from: number,
  to: number,
) {
  const busy = new Map<number, Interval[]>();
  const usable = new Set<number>();
  for (const host of hosts) {
    const [connection] = await db.query('SELECT broken FROM calendar_connections WHERE user_id = $1', [host.id]);
    if (!calendar || !connection) {
      if (!calendar?.required) usable.add(host.id);
      continue;
    }
    try {
      busy.set(host.id, await calendar.freeBusy(host.id, from, to));
      usable.add(host.id);
    } catch (error) {
      console.error(`freeBusy başarısız (kullanıcı ${host.id}):`, (error as Error).message);
    }
  }
  return { busy, usable };
}

function slotsFor(type: EventType, list: HostSchedule[], now: number): Slot[] {
  return computeSlots(list, {
    now,
    durationMin: type.duration_min,
    bufferMin: type.buffer_min,
    stepMin: stepFor(type),
    minNoticeMin: type.min_notice_min,
    maxDays: type.max_days,
    mode: type.mode,
  });
}

async function prepare(db: Db, calendar: CalendarPort | null, type: EventType, now: number, personId?: number) {
  const hosts = await selectedHosts(db.query, type, personId);
  const { busy, usable } = await externalBusy(db, calendar, hosts, now, now + (type.max_days + 1) * DAY);
  const available = hosts.filter((h) => usable.has(h.id));
  // Ortak toplantıda tek kişi bile okunamıyorsa hiç saat verilmez.
  const bookable = type.mode === 'collective' && available.length !== hosts.length ? [] : available;
  return { hosts: bookable, busy };
}

export async function listSlots(
  db: Db,
  calendar: CalendarPort | null,
  type: EventType,
  options: { now?: number; personId?: number; excludeBookingId?: number } = {},
): Promise<Slot[]> {
  const now = options.now ?? Date.now();
  const { hosts, busy } = await prepare(db, calendar, type, now, options.personId);
  return slotsFor(type, await schedules(db.query, hosts, busy, options.excludeBookingId), now);
}

/** Aynı kişiye eş zamanlı yazımları sıraya sokar. */
async function lockHosts(query: Query, ids: number[]) {
  for (const id of [...ids].sort((a, b) => a - b)) await query('SELECT pg_advisory_xact_lock($1)', [id]);
}

async function leastLoaded(query: Query, ids: number[]): Promise<number> {
  const counts = await query(
    `SELECT user_id, count(*)::int AS n FROM booking_hosts WHERE active AND upper(during) > now() AND user_id = ANY($1::int[]) GROUP BY user_id`,
    [ids],
  );
  const load = (id: number) => counts.find((c) => c.user_id === id)?.n ?? 0;
  return [...ids].sort((a, b) => load(a) - load(b) || a - b)[0];
}

const isOverlap = (error: unknown) => (error as { code?: string }).code === '23P01';
const taken = () => new BookingError('Bu saat az önce doldu. Lütfen başka bir saat seçin.');

export type Guest = {
  name: string;
  email: string;
  note: string;
  lastName?: string;
  phone?: string;
  organization?: string;
  answers?: { question: string; answer: string }[];
  privacyAck?: boolean;
  marketingConsent?: boolean;
  whatsappOk?: boolean;
};

const fullName = (guest: Guest) => [guest.name, guest.lastName].filter(Boolean).join(' ');

export function validateGuest(guest: Guest): Guest {
  const name = guest.name.trim();
  const email = guest.email.trim().toLowerCase();
  const note = guest.note.trim();
  if (!name || name.length > 120) throw new BookingError('Lütfen adınızı yazın.');
  if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BookingError('E-posta geçersiz.');
  if (note.length > 1000) throw new BookingError('Not en fazla 1000 karakter olabilir.');
  return {
    name,
    email,
    note,
    lastName: (guest.lastName ?? '').trim(),
    phone: (guest.phone ?? '').trim(),
    organization: (guest.organization ?? '').trim(),
    answers: guest.answers ?? [],
    privacyAck: guest.privacyAck === true,
    marketingConsent: guest.marketingConsent === true,
    whatsappOk: guest.whatsappOk === true,
  };
}

export async function createBooking(
  db: Db,
  calendar: CalendarPort | null,
  input: { type: EventType; start: number; guest: Guest; personId?: number; now?: number },
): Promise<{ token: string; syncFailed: boolean; sent: { mail: boolean; whatsapp: boolean } }> {
  const { type, start } = input;
  const guest = validateGuest(input.guest);
  const now = input.now ?? Date.now();
  const { hosts, busy } = await prepare(db, calendar, type, now, input.personId);
  const end = start + type.duration_min * 60_000;
  const token = randomToken();

  let created: { bookingId: number; hostIds: number[] };
  try {
    created = await db.tx(async (query) => {
      await lockHosts(query, hosts.map((h) => h.id));
      const slot = slotsFor(type, await schedules(query, hosts, busy), now).find((s) => s.start === start);
      if (!slot) throw taken();
      const hostIds = type.mode === 'round_robin' ? [await leastLoaded(query, slot.hostIds)] : slot.hostIds;
      const bookingId = await insertBooking(query, { type, start, end, token, guest, hostIds });
      return { bookingId, hostIds };
    });
  } catch (error) {
    if (isOverlap(error)) throw taken();
    throw error;
  }

  const synced = await pushToCalendar(db, calendar, created, type, guest, start, end, token);
  await flushWebhooks(db);
  const sent = await notifyBooking(db, created.bookingId, 'confirmed');
  return { token, syncFailed: !synced, sent };
}

/** Kontağı, randevuyu ve kişilerin dolu saatini yazar. İşlem (tx) içinde çağrılır. */
async function insertBooking(
  query: Query,
  input: { type: EventType; start: number; end: number; token: string; guest: Guest; hostIds: number[] },
): Promise<number> {
  const { type, start, end, token, guest, hostIds } = input;
  // Form herkese açık olduğu için mevcut kontağın dolu alanları ezilmez, yalnızca boşlar tamamlanır.
  const [contact] = await query(
    `INSERT INTO contacts (company_id, email, first_name, last_name, phone, organization)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (company_id, email) DO UPDATE SET
       last_name = COALESCE(NULLIF(contacts.last_name, ''), excluded.last_name),
       phone = COALESCE(NULLIF(contacts.phone, ''), excluded.phone),
       organization = COALESCE(NULLIF(contacts.organization, ''), excluded.organization)
     RETURNING id`,
    [type.company_id, guest.email, guest.name, guest.lastName, guest.phone, guest.organization],
  );
  // Rıza metni sunucuda üretilip randevuyla saklanır; formdan gelen metne güvenilmez.
  let consentText = '';
  let whatsappText = '';
  if (guest.marketingConsent || guest.whatsappOk) {
    const [legal] = await query('SELECT name, privacy_text, consent_text, legal FROM companies WHERE id = $1', [type.company_id]);
    if (guest.marketingConsent) consentText = renderDoc('acik-riza', legal as LegalCompany);
    if (guest.whatsappOk) whatsappText = whatsappConsent(legal as LegalCompany);
  }
  const [booking] = await query(
    `INSERT INTO bookings (company_id, event_type_id, token, starts_at, ends_at, guest_name, guest_email, guest_note,
       contact_id, answers, privacy_ack_at, consent_at, consent_text, guest_phone, whatsapp_ok_at, whatsapp_consent_text)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
    [type.company_id, type.id, token, new Date(start), new Date(end), fullName(guest), guest.email, guest.note,
      contact.id, JSON.stringify(guest.answers), guest.privacyAck ? new Date() : null,
      guest.marketingConsent ? new Date() : null, consentText, guest.whatsappOk ? guest.phone ?? '' : '', guest.whatsappOk ? new Date() : null, whatsappText],
  );
  for (const userId of hostIds) {
    await query(`INSERT INTO booking_hosts (booking_id, user_id, during) VALUES ($1,$2,tstzrange($3,$4))`, [
      booking.id,
      userId,
      new Date(start),
      new Date(end),
    ]);
  }
  await queueWebhook(query, booking.id, 'booking.created');
  return booking.id as number;
}

/**
 * Ekibin panelden girdiği randevu. Çalışma saatleri ve en erken süre kuralı uygulanmaz;
 * aynı kişiye çakışan randevu yine yazılamaz. Google'da dolu görünüyorsa `force` gerekir.
 */
export async function createManualBooking(
  db: Db,
  calendar: CalendarPort | null,
  input: { type: EventType; start: number; guest: Guest; hostIds: number[]; force?: boolean; now?: number },
): Promise<{ token: string; syncFailed: boolean }> {
  const { type, start } = input;
  const guest = validateGuest(input.guest);
  const now = input.now ?? Date.now();
  if (!Number.isFinite(start) || start <= now) throw new BookingError('Gelecekte bir tarih ve saat seçin.');
  const allowed = (await hostsOf(db.query, type)).map((h) => h.id);
  const hostIds = input.hostIds.filter((id) => allowed.includes(id));
  if (!hostIds.length || hostIds.length !== input.hostIds.length) throw new BookingError('Kişi bu görüşme türüne atanmamış.');
  const end = start + type.duration_min * 60_000;

  if (calendar && !input.force) {
    const { busy } = await externalBusy(db, calendar, hostIds.map((id) => ({ id })), start, end);
    if ([...busy.values()].flat().some((b) => b.start < end && b.end > start)) {
      throw new BookingError('Bu saat Google Takvim’de dolu. Yine de oluşturmak için kutuyu işaretleyin.');
    }
  }

  const token = randomToken();
  let bookingId: number;
  try {
    bookingId = await db.tx(async (query) => {
      await lockHosts(query, hostIds);
      return insertBooking(query, { type, start, end, token, guest, hostIds });
    });
  } catch (error) {
    if (isOverlap(error)) throw new BookingError('Bu kişinin bu saatte başka bir randevusu var.');
    throw error;
  }
  const synced = await pushToCalendar(db, calendar, { bookingId, hostIds }, type, guest, start, end, token);
  await flushWebhooks(db);
  await notifyBooking(db, bookingId, 'confirmed');
  return { token, syncFailed: !synced };
}

/** Randevu kesinleştikten sonra takvime yazar. Google hatası randevuyu silmez, panelde işaretlenir. */
async function pushToCalendar(
  db: Db,
  calendar: CalendarPort | null,
  created: { bookingId: number; hostIds: number[] },
  type: EventType,
  guest: Guest,
  start: number,
  end: number,
  token: string,
): Promise<boolean> {
  if (!calendar) return true;
  const users = await db.query(
    `SELECT u.id, u.email, c.google_email FROM users u
       LEFT JOIN calendar_connections c ON c.user_id = u.id
      WHERE u.id = ANY($1::int[]) ORDER BY u.id`,
    [created.hostIds],
  );
  const owner = users.find((u) => u.google_email);
  if (!owner) return !calendar.required;
  const [company] = await db.query('SELECT name FROM companies WHERE id = $1', [type.company_id]);
  try {
    const event = await calendar.insert(owner.id, {
      summary: `${type.name}: ${fullName(guest)} (${company.name})`,
      description: guest.note,
      start: new Date(start),
      end: new Date(end),
      attendees: [guest.email, ...users.filter((u) => u.id !== owner.id).map((u) => u.google_email ?? u.email)],
      location: type.location_kind === 'meet' ? undefined : type.location_detail,
      meet: type.location_kind === 'meet',
      requestId: token,
    });
    await db.query(
      'UPDATE bookings SET google_event_id = $1, google_owner_id = $2, meet_url = $3, google_account = $4 WHERE id = $5',
      [event.id, owner.id, event.meetUrl, owner.google_email, created.bookingId],
    );
    return true;
  } catch (error) {
    console.error('Takvime yazılamadı:', (error as Error).message);
    return false;
  }
}

export async function cancelBooking(db: Db, calendar: CalendarPort | null, bookingId: number) {
  const booking = await db.tx(async (query) => {
    const [row] = await query(
      `UPDATE bookings SET status = 'cancelled' WHERE id = $1 AND status = 'confirmed' AND starts_at > now()
       RETURNING google_event_id, google_owner_id`,
      [bookingId],
    );
    if (!row) throw new BookingError('Bu randevu iptal edilemiyor.');
    await query('UPDATE booking_hosts SET active = false WHERE booking_id = $1', [bookingId]);
    await queueWebhook(query, bookingId, 'booking.cancelled');
    return row;
  });
  if (calendar && booking.google_event_id && booking.google_owner_id) {
    await calendar
      .remove(booking.google_owner_id, booking.google_event_id)
      .catch((error) => console.error('Takvimden silinemedi:', error.message));
  }
  await flushWebhooks(db);
  await notifyBooking(db, bookingId, 'cancelled');
}

/** Erteleme aynı kişilerle yapılır. */
export async function rescheduleBooking(
  db: Db,
  calendar: CalendarPort | null,
  input: { bookingId: number; type: EventType; start: number; now?: number },
) {
  const { bookingId, type, start } = input;
  const now = input.now ?? Date.now();
  const hosts = await db.query<{ id: number; timezone: string }>(
    `SELECT u.id, u.timezone FROM booking_hosts b JOIN users u ON u.id = b.user_id WHERE b.booking_id = $1`,
    [bookingId],
  );
  const { busy, usable } = await externalBusy(db, calendar, hosts, now, now + (type.max_days + 1) * DAY);
  if (!hosts.length || hosts.some((h) => !usable.has(h.id))) throw taken();
  const end = start + type.duration_min * 60_000;
  let booking: { google_event_id: string | null; google_owner_id: number | null };
  try {
    booking = await db.tx(async (query) => {
      await lockHosts(query, hosts.map((h) => h.id));
      const list = await schedules(query, hosts, busy, bookingId);
      const slot = computeSlots(list, {
        now,
        durationMin: type.duration_min,
        bufferMin: type.buffer_min,
        stepMin: stepFor(type),
        minNoticeMin: type.min_notice_min,
        maxDays: type.max_days,
        mode: 'collective',
      }).find((s) => s.start === start);
      if (!slot) throw taken();
      const [row] = await query(
        `UPDATE bookings SET starts_at = $1, ends_at = $2, moved_at = now(), reminded_day_at = NULL, reminded_hour_at = NULL
          WHERE id = $3 AND status = 'confirmed' AND starts_at > now()
         RETURNING google_event_id, google_owner_id`,
        [new Date(start), new Date(end), bookingId],
      );
      if (!row) throw new BookingError('Bu randevu ertelenemiyor.');
      await query('UPDATE booking_hosts SET during = tstzrange($1,$2) WHERE booking_id = $3', [
        new Date(start),
        new Date(end),
        bookingId,
      ]);
      await queueWebhook(query, bookingId, 'booking.rescheduled');
      return row;
    });
  } catch (error) {
    if (isOverlap(error)) throw taken();
    throw error;
  }
  if (calendar && booking.google_event_id && booking.google_owner_id) {
    await calendar
      .move(booking.google_owner_id, booking.google_event_id, new Date(start), new Date(end))
      .catch((error) => console.error('Takvimde taşınamadı:', error.message));
  }
  await flushWebhooks(db);
  await notifyBooking(db, bookingId, 'moved');
}
