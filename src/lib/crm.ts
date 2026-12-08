import type { Db } from './db.ts';
import { InputError, isSuperAdmin, type User } from './admin.ts';

export const STATUSES = { yeni: 'Yeni', gorusuldu: 'Görüşüldü', takipte: 'Takipte', musteri: 'Müşteri', olumsuz: 'Olumsuz' } as const;
export type Status = keyof typeof STATUSES;

export type Contact = {
  id: number;
  company_id: number;
  company_name: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  organization: string;
  status: Status;
  created_at: string;
  booking_count: number;
  last_booking: string | null;
  consent: boolean; // geçerli (geri alınmamış) pazarlama rızası
  can_manage: boolean; // şirket yöneticisi: silebilir, dışa aktarabilir, tüm geçmişi görür
};

// $1 = kullanıcı, $2 = süper admin mi.
const MANAGES = `($2::boolean OR EXISTS (SELECT 1 FROM memberships m JOIN companies mc ON mc.id = m.company_id
  WHERE m.company_id = k.company_id AND m.user_id = $1 AND m.role = 'admin' AND mc.active))`;
// Üye yalnızca kendisiyle randevusu olan kontakları görür.
const SEES = `(${MANAGES} OR EXISTS (SELECT 1 FROM bookings b
  JOIN booking_hosts h ON h.booking_id = b.id AND h.user_id = $1
  JOIN memberships m ON m.company_id = b.company_id AND m.user_id = $1
  JOIN companies sc ON sc.id = b.company_id AND sc.active
  WHERE b.contact_id = k.id))`;

const SELECT = `SELECT k.*, c.name AS company_name, ${MANAGES} AS can_manage,
    (SELECT count(*)::int FROM bookings b WHERE b.contact_id = k.id) AS booking_count,
    (SELECT max(b.starts_at) FROM bookings b WHERE b.contact_id = k.id) AS last_booking,
    EXISTS (SELECT 1 FROM bookings b WHERE b.contact_id = k.id
       AND b.consent_at > COALESCE(k.consent_withdrawn_at, '-infinity'::timestamptz)) AS consent
  FROM contacts k JOIN companies c ON c.id = k.company_id
  WHERE ${SEES}`;

/** from/to: randevu günü (YYYY-MM-DD, Türkiye saati), ikisi de dahil. */
export type Filter = { search?: string; companyId?: number; status?: string; from?: string; to?: string };

// Geçersiz tarih (ör. 2026-02-31) veritabanına gitmeden yok sayılır.
const day = (value?: string) => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? value : null;
};

export function listContacts(db: Db, user: User, filter: Filter = {}): Promise<Contact[]> {
  const search = filter.search?.trim().replace(/[\\%_]/g, '\\$&');
  return db.query<Contact>(
    `${SELECT}
       AND ($3::text IS NULL OR concat_ws(' ', k.first_name, k.last_name, k.email, k.phone, k.organization) ILIKE '%' || $3 || '%')
       AND ($4::int IS NULL OR k.company_id = $4)
       AND ($5::text IS NULL OR k.status = $5)
       AND (($6::date IS NULL AND $7::date IS NULL) OR EXISTS (
         SELECT 1 FROM bookings d WHERE d.contact_id = k.id AND d.status = 'confirmed'
            AND ($6::date IS NULL OR (d.starts_at AT TIME ZONE 'Europe/Istanbul')::date >= $6::date)
            AND ($7::date IS NULL OR (d.starts_at AT TIME ZONE 'Europe/Istanbul')::date <= $7::date)))
     ORDER BY last_booking DESC NULLS LAST, k.id DESC LIMIT 1000`,
    [
      user.id,
      isSuperAdmin(user),
      search || null,
      filter.companyId || null,
      filter.status && filter.status in STATUSES ? filter.status : null,
      day(filter.from),
      day(filter.to),
    ],
  );
}

export async function getContact(db: Db, user: User, id: number) {
  if (!Number.isInteger(id)) return null;
  const [contact] = await db.query<Contact>(`${SELECT} AND k.id = $3`, [user.id, isSuperAdmin(user), id]);
  if (!contact) return null;
  const bookings = await db.query(
    `SELECT b.id, b.starts_at, b.status, b.attendance, b.outcome_note, b.guest_note, b.answers, b.privacy_ack_at, b.consent_at, b.consent_text, t.name AS type_name,
            (SELECT string_agg(u.name, ', ') FROM booking_hosts h JOIN users u ON u.id = h.user_id WHERE h.booking_id = b.id) AS hosts
       FROM bookings b JOIN event_types t ON t.id = b.event_type_id
      WHERE b.contact_id = $1
        AND ($3::boolean OR EXISTS (SELECT 1 FROM booking_hosts h WHERE h.booking_id = b.id AND h.user_id = $2))
      ORDER BY b.starts_at DESC`,
    [id, user.id, contact.can_manage],
  );
  const notes = await db.query(
    `SELECT n.body, n.created_at, u.name AS author FROM contact_notes n LEFT JOIN users u ON u.id = n.user_id
      WHERE n.contact_id = $1 ORDER BY n.created_at DESC, n.id DESC`,
    [id],
  );
  return { contact, bookings, notes };
}

async function visible(db: Db, user: User, id: number) {
  const found = await getContact(db, user, id);
  if (!found) throw new InputError('Kontak bulunamadı.');
  return found.contact;
}

export async function updateContact(
  db: Db,
  user: User,
  id: number,
  data: { firstName: string; lastName: string; phone: string; organization: string; status: string },
) {
  await visible(db, user, id);
  const firstName = data.firstName.trim().slice(0, 80);
  if (!firstName) throw new InputError('Ad boş olamaz.');
  if (!(data.status in STATUSES)) throw new InputError('Durum geçersiz.');
  await db.query(
    'UPDATE contacts SET first_name=$1, last_name=$2, phone=$3, organization=$4, status=$5 WHERE id=$6',
    [firstName, data.lastName.trim().slice(0, 80), data.phone.trim().slice(0, 40), data.organization.trim().slice(0, 120), data.status, id],
  );
}

export async function addNote(db: Db, user: User, id: number, body: string) {
  await visible(db, user, id);
  const text = body.trim().slice(0, 2000);
  if (!text) throw new InputError('Not boş olamaz.');
  await db.query('INSERT INTO contact_notes (contact_id, user_id, body) VALUES ($1,$2,$3)', [id, user.id, text]);
}

export async function withdrawConsent(db: Db, user: User, id: number) {
  await visible(db, user, id);
  await db.query('UPDATE contacts SET consent_withdrawn_at = now() WHERE id = $1', [id]);
}

/** Kişisel veri silme talebi: kontak, notları ve randevulardaki kimlik bilgileri temizlenir. */
export async function deleteContact(db: Db, user: User, id: number) {
  const contact = await visible(db, user, id);
  if (!contact.can_manage) throw new InputError('Silme yetkisi şirket yöneticisindedir.');
  const [upcoming] = await db.query(
    `SELECT 1 FROM bookings WHERE contact_id = $1 AND status = 'confirmed' AND ends_at > now()`,
    [id],
  );
  if (upcoming) throw new InputError('Önce bu kişinin yaklaşan randevularını iptal edin.');
  await db.tx(async (query) => {
    await query(
      `UPDATE bookings SET guest_name = 'Silinmiş kişi', guest_email = '', guest_note = '', answers = '[]', consent_text = '', outcome_note = '', contact_id = NULL
        WHERE contact_id = $1`,
      [id],
    );
    await query('DELETE FROM contacts WHERE id = $1', [id]);
  });
}

export const ATTENDANCE = { geldi: 'Geldi', gelmedi: 'Gelmedi' } as const;

/** Başlamış görüşmenin sonucu. Randevudaki kişi veya şirket yöneticisi yazabilir. */
export async function setOutcome(db: Db, user: User, bookingId: number, attendance: string, note: string) {
  if (attendance && !(attendance in ATTENDANCE)) throw new InputError('Durum geçersiz.');
  const [row] = await db.query(
    `UPDATE bookings b SET attendance = $4, outcome_note = $5
      WHERE b.id = $3 AND b.status = 'confirmed' AND b.starts_at <= now()
        AND ($2::boolean
          OR EXISTS (SELECT 1 FROM booking_hosts h JOIN memberships m ON m.user_id = h.user_id AND m.company_id = b.company_id
                      WHERE h.booking_id = b.id AND h.user_id = $1)
          OR EXISTS (SELECT 1 FROM memberships m WHERE m.company_id = b.company_id AND m.user_id = $1 AND m.role = 'admin'))
      RETURNING b.id`,
    [user.id, isSuperAdmin(user), bookingId || 0, attendance || null, note.trim().slice(0, 2000)],
  );
  if (!row) throw new InputError('Bu görüşmenin sonucu henüz girilemiyor.');
}

export function toCsv(contacts: Contact[]): string {
  const cell = (value: unknown) => {
    let text = String(value ?? '');
    // Excel'in hücreyi formül olarak çalıştırmasını engeller.
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const rows = contacts.map((c) => [
    c.company_name, c.first_name, c.last_name, c.email, c.phone, c.organization, STATUSES[c.status], c.booking_count,
    c.consent ? 'Evet' : 'Hayır',
    c.last_booking ? new Date(c.last_booking).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' }) : '',
  ]);
  const header = ['Şirket', 'Ad', 'Soyad', 'E-posta', 'Telefon', 'Kurum', 'Durum', 'Randevu sayısı', 'Pazarlama izni', 'Son randevu'];
  return '﻿' + [header, ...rows].map((row) => row.map(cell).join(';')).join('\r\n');
}
