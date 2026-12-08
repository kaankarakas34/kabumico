import type { Db } from './db.ts';

export type User = { id: number; email: string; name: string; slug: string; timezone: string };
export type Company = { id: number; name: string; slug: string; timezone: string; active: boolean; assignment: 'auto' | 'choose'; questions: { label: string; required: boolean }[]; privacy_text: string; consent_text: string; legal: import('./privacy.ts').Legal };

export class InputError extends Error {}

// Kök adresteki sayfalarla çakışmaması gereken adlar.
const RESERVED = new Set(['panel', 'giris', 'kayit', 'randevu', 'api', '_next', 'favicon.ico']);

export function slugify(value: string): string {
  const map: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' };
  return value
    .toLocaleLowerCase('tr')
    .replace(/[çğıöşü]/g, (c) => map[c])
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export const isSuperAdmin = (user: { email: string }) =>
  (process.env.SUPER_ADMIN_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .includes(user.email.toLowerCase());

/** Kullanıcının bu şirketteki yetkisi; yetkisi yoksa null. Tüm panel işlemleri buradan geçer. */
export async function companyAccess(db: Db, user: User, slug: string) {
  const [company] = await db.query<Company>('SELECT * FROM companies WHERE slug = $1', [slug]);
  if (!company) return null;
  if (isSuperAdmin(user)) return { company, role: 'admin' as const };
  const [membership] = await db.query('SELECT role FROM memberships WHERE company_id = $1 AND user_id = $2', [
    company.id,
    user.id,
  ]);
  if (!membership || !company.active) return null;
  return { company, role: membership.role as 'admin' | 'member' };
}

export async function createCompany(db: Db, name: string, timezone = 'Europe/Istanbul') {
  const slug = slugify(name);
  if (!slug || RESERVED.has(slug)) throw new InputError('Bu şirket adı kullanılamıyor.');
  const [row] = await db.query<Company>(
    'INSERT INTO companies (name, slug, timezone) VALUES ($1,$2,$3) ON CONFLICT (slug) DO NOTHING RETURNING *',
    [name.trim(), slug, timezone],
  );
  if (!row) throw new InputError('Bu isimde bir şirket zaten var.');
  return row;
}

/** E-posta ile kişi bulur veya açar. Yeni kişiye hafta içi 09:00–17:00 verilir. */
export async function ensureUser(db: Db, email: string, name: string): Promise<User> {
  const clean = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) throw new InputError('E-posta geçersiz.');
  const [existing] = await db.query<User>('SELECT * FROM users WHERE email = $1', [clean]);
  if (existing) return existing;

  const base = slugify(name) || slugify(clean.split('@')[0]) || 'kisi';
  let slug = base;
  for (let i = 2; (await db.query('SELECT 1 FROM users WHERE slug = $1', [slug])).length; i++) slug = `${base}-${i}`;

  const [user] = await db.query<User>('INSERT INTO users (email, name, slug) VALUES ($1,$2,$3) RETURNING *', [
    clean,
    name.trim() || clean.split('@')[0],
    slug,
  ]);
  for (let weekday = 1; weekday <= 5; weekday++) {
    await db.query('INSERT INTO availability_rules (user_id, weekday, start_min, end_min) VALUES ($1,$2,540,1020)', [
      user.id,
      weekday,
    ]);
  }
  return user;
}

export async function addMember(db: Db, companyId: number, email: string, name: string, role: 'admin' | 'member') {
  const user = await ensureUser(db, email, name);
  await db.query(
    `INSERT INTO memberships (company_id, user_id, role) VALUES ($1,$2,$3)
     ON CONFLICT (company_id, user_id) DO UPDATE SET role = excluded.role`,
    [companyId, user.id, role],
  );
  return user;
}

export async function removeMember(db: Db, companyId: number, userId: number) {
  await db.query('DELETE FROM memberships WHERE company_id = $1 AND user_id = $2', [companyId, userId]);
  await db.query(
    `DELETE FROM event_type_hosts WHERE user_id = $2
       AND event_type_id IN (SELECT id FROM event_types WHERE company_id = $1)`,
    [companyId, userId],
  );
}

export type EventTypeInput = {
  name: string;
  description: string;
  durationMin: number;
  bufferMin: number;
  minNoticeMin: number;
  maxDays: number;
  mode: string;
  locationKind: string;
  locationDetail: string;
  hostIds: number[];
};

export async function saveEventType(db: Db, companyId: number, input: EventTypeInput, id?: number) {
  const name = input.name.trim();
  const slug = slugify(name);
  if (!slug) throw new InputError('Toplantı adı gerekli.');
  const within = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;
  if (!within(input.durationMin, 5, 480)) throw new InputError('Süre 5–480 dakika olmalı.');
  if (!within(input.bufferMin, 0, 240)) throw new InputError('Ara süre 0–240 dakika olmalı.');
  if (!within(input.minNoticeMin, 0, 43200)) throw new InputError('En erken rezervasyon geçersiz.');
  if (!within(input.maxDays, 1, 60)) throw new InputError('İleri tarih 1–60 gün olmalı.');
  if (!['single', 'round_robin', 'collective'].includes(input.mode)) throw new InputError('Atama türü geçersiz.');
  if (!['meet', 'phone', 'address'].includes(input.locationKind)) throw new InputError('Konum türü geçersiz.');

  const members = await db.query('SELECT user_id FROM memberships WHERE company_id = $1', [companyId]);
  const hostIds = input.hostIds.filter((h) => members.some((m) => m.user_id === h));
  if (!hostIds.length) throw new InputError('En az bir kişi seçin.');

  const [clash] = await db.query('SELECT 1 FROM event_types WHERE company_id = $1 AND slug = $2 AND id <> $3', [
    companyId,
    slug,
    id ?? 0,
  ]);
  if (clash) throw new InputError('Bu isimde bir toplantı tipi var.');

  const values = [
    name,
    slug,
    input.description.trim().slice(0, 500),
    input.durationMin,
    input.bufferMin,
    input.minNoticeMin,
    input.maxDays,
    input.mode,
    input.locationKind,
    input.locationDetail.trim().slice(0, 200),
  ];

  return db.tx(async (query) => {
    const [row] = id
      ? await query(
          // Link değişmesin diye düzenlemede slug korunur.
          `UPDATE event_types SET name=$1, description=$3, duration_min=$4, buffer_min=$5, min_notice_min=$6,
             max_days=$7, mode=$8, location_kind=$9, location_detail=$10
            WHERE id=$11 AND company_id=$12 AND $2::text IS NOT NULL RETURNING id`,
          [...values, id, companyId],
        )
      : await query(
          `INSERT INTO event_types (name, slug, description, duration_min, buffer_min, min_notice_min, max_days,
             mode, location_kind, location_detail, company_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
          [...values, companyId],
        );
    if (!row) throw new InputError('Toplantı tipi bulunamadı.');
    await query('DELETE FROM event_type_hosts WHERE event_type_id = $1', [row.id]);
    for (const hostId of hostIds) {
      await query('INSERT INTO event_type_hosts (event_type_id, user_id) VALUES ($1,$2)', [row.id, hostId]);
    }
    return row.id as number;
  });
}
