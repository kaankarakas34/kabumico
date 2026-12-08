// Ekip takvimi ve elle randevu için yetkiye göre sorgular.
import { DateTime } from 'luxon';
import { isSuperAdmin, type User } from './admin.ts';
import { BookingError, cancelBooking, type CalendarPort } from './booking.ts';
import type { Db } from './db.ts';

// $1 = kullanıcı, $2 = süper admin mi. Şirket yöneticisi şirketinin tamamını yönetir.
const manages = (companyColumn: string) => `($2::boolean OR EXISTS (SELECT 1 FROM memberships am
  WHERE am.company_id = ${companyColumn} AND am.user_id = $1 AND am.role = 'admin'))`;

export type ManualChoice = {
  type_id: number;
  type_name: string;
  duration_min: number;
  company_name: string;
  user_id: number; // 0: görüşme türündeki herkes birlikte
  user_name: string;
};

/** Elle randevuda seçilebilecek (görüşme türü, kişi) çiftleri. Üye yalnızca kendisini seçebilir. */
export async function manualChoices(db: Db, user: User): Promise<ManualChoice[]> {
  const rows = await db.query(
    `SELECT t.id AS type_id, t.name AS type_name, t.duration_min, t.mode, c.name AS company_name,
            u.id AS user_id, u.name AS user_name, ${manages('c.id')} AS managed
       FROM event_types t
       JOIN companies c ON c.id = t.company_id AND c.active
       JOIN event_type_hosts h ON h.event_type_id = t.id
       JOIN memberships m ON m.user_id = h.user_id AND m.company_id = c.id
       JOIN users u ON u.id = h.user_id
      WHERE t.active
      ORDER BY c.name, t.duration_min, t.id, u.name`,
    [user.id, isSuperAdmin(user)],
  );
  const choices: ManualChoice[] = [];
  for (const row of rows) {
    if (!row.managed && row.user_id !== user.id) continue;
    if (row.mode !== 'collective') choices.push(row);
    // Ortak toplantı yalnızca bir kez listelenir.
    else if (!choices.some((c) => c.type_id === row.type_id)) {
      choices.push({ ...row, user_id: 0, user_name: 'Herkes birlikte' });
    }
  }
  return choices;
}

export type TeamBooking = {
  id: number;
  starts_at: Date;
  ends_at: Date;
  company_name: string;
  type_name: string;
  guest_name: string | null; // null: ayrıntıyı görme yetkisi yok, yalnızca "dolu"
  hosts: string;
  meet_url: string | null;
  attendance: string | null;
  can_cancel: boolean;
};

/** Haftanın pazartesisi (YYYY-MM-DD). Geçersiz değer bugünün haftasına döner. */
export function weekStart(value: string | undefined, zone: string, now = Date.now()) {
  const parsed = value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? DateTime.fromISO(value, { zone }) : null;
  return (parsed?.isValid ? parsed : DateTime.fromMillis(now, { zone })).startOf('week');
}

/**
 * Kullanıcının üye olduğu (süper adminde tüm) şirketlerin haftalık randevuları.
 * Üye, başkasının randevusunda ziyaretçi bilgisini görmez.
 */
export async function teamWeek(
  db: Db,
  user: User,
  from: Date,
  to: Date,
  filter: { companyId?: number; personId?: number } = {},
): Promise<TeamBooking[]> {
  const mine = `EXISTS (SELECT 1 FROM booking_hosts mh WHERE mh.booking_id = b.id AND mh.user_id = $1)`;
  const details = `(${manages('b.company_id')} OR ${mine})`;
  return db.query<TeamBooking>(
    `SELECT b.id, b.starts_at, b.ends_at, c.name AS company_name, t.name AS type_name,
            CASE WHEN ${details} THEN b.guest_name END AS guest_name,
            CASE WHEN ${details} THEN b.meet_url END AS meet_url,
            CASE WHEN ${details} THEN b.attendance END AS attendance,
            (${details} AND b.starts_at > now()) AS can_cancel,
            (SELECT string_agg(u.name, ', ' ORDER BY u.name) FROM booking_hosts h JOIN users u ON u.id = h.user_id
              WHERE h.booking_id = b.id) AS hosts
       FROM bookings b
       JOIN companies c ON c.id = b.company_id AND c.active
       JOIN event_types t ON t.id = b.event_type_id
      WHERE b.status = 'confirmed' AND b.starts_at >= $3 AND b.starts_at < $4
        AND ($2::boolean OR EXISTS (SELECT 1 FROM memberships m WHERE m.company_id = b.company_id AND m.user_id = $1))
        AND ($5::int IS NULL OR b.company_id = $5)
        AND ($6::int IS NULL OR EXISTS (SELECT 1 FROM booking_hosts f WHERE f.booking_id = b.id AND f.user_id = $6))
      ORDER BY b.starts_at, b.id`,
    [user.id, isSuperAdmin(user), from, to, filter.companyId || null, filter.personId || null],
  );
}

/** Randevuyu görüşmeyi yapan kişi, şirket yöneticisi veya süper admin iptal edebilir. */
export async function cancelTeamBooking(db: Db, calendar: CalendarPort | null, user: User, bookingId: number) {
  const [allowed] = await db.query(
    `SELECT 1 FROM bookings b
      WHERE b.id = $3 AND (${manages('b.company_id')}
         OR EXISTS (SELECT 1 FROM booking_hosts h JOIN memberships m ON m.user_id = h.user_id AND m.company_id = b.company_id
                     WHERE h.booking_id = b.id AND h.user_id = $1))`,
    [user.id, isSuperAdmin(user), bookingId || 0],
  );
  if (!allowed) throw new BookingError('Bu randevuyu iptal etme yetkiniz yok.');
  await cancelBooking(db, calendar, bookingId);
}

/** Takvim süzgecindeki şirket ve kişi listeleri. */
export async function teamFilters(db: Db, user: User) {
  const companies = await db.query<{ id: number; name: string }>(
    `SELECT c.id, c.name FROM companies c
      WHERE c.active AND ($2::boolean OR EXISTS (SELECT 1 FROM memberships m WHERE m.company_id = c.id AND m.user_id = $1))
      ORDER BY c.name`,
    [user.id, isSuperAdmin(user)],
  );
  const people = await db.query<{ id: number; name: string }>(
    `SELECT DISTINCT u.id, u.name FROM users u JOIN memberships m ON m.user_id = u.id
      WHERE m.company_id = ANY($1::int[]) ORDER BY u.name`,
    [companies.map((c) => c.id)],
  );
  return { companies, people };
}
