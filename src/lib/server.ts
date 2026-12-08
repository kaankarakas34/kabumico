// Next.js'e bağlı yardımcılar: oturum, takvim bağlantısı, istek sınırı.
import { cookies, headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { getDb } from './db.ts';
import { companyAccess, isSuperAdmin, type User } from './admin.ts';
import type { CalendarPort } from './booking.ts';
import { deleteEvent, freeBusy, googleConfigured, insertEvent, moveEvent } from './google.ts';
import { randomToken, sha256 } from './crypto.ts';

const SESSION = 'oturum';
const SESSION_DAYS = 14;

export const cookieOptions = (maxAge: number) => ({
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: (process.env.APP_URL ?? '').startsWith('https://'),
  path: '/',
  maxAge,
});

export async function startSession(userId: number) {
  const db = await getDb();
  const token = randomToken();
  const maxAge = SESSION_DAYS * 86_400;
  await db.query('DELETE FROM sessions WHERE expires_at < now()');
  await db.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1,$2,$3)', [
    sha256(token),
    userId,
    new Date(Date.now() + maxAge * 1000),
  ]);
  (await cookies()).set(SESSION, token, cookieOptions(maxAge));
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(SESSION)?.value;
  if (token) await (await getDb()).query('DELETE FROM sessions WHERE token_hash = $1', [sha256(token)]);
  jar.delete(SESSION);
}

export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(SESSION)?.value;
  if (!token) return null;
  const [user] = await (await getDb()).query<User>(
    `SELECT u.id, u.email, u.name, u.slug, u.timezone FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [sha256(token)],
  );
  return user ?? null;
}

export async function requireUser(): Promise<User> {
  return (await currentUser()) ?? redirect('/giris');
}

export async function requireSuperAdmin() {
  const user = await requireUser();
  if (!isSuperAdmin(user)) notFound();
  return user;
}

export async function requireCompanyAdmin(slug: string) {
  const user = await requireUser();
  const db = await getDb();
  const access = await companyAccess(db, user, slug);
  if (!access || access.role !== 'admin') notFound();
  return { user, db, company: access.company };
}

export async function calendarPort(): Promise<CalendarPort | null> {
  if (!googleConfigured()) return null;
  const db = await getDb();
  return {
    required: true,
    freeBusy: (userId, from, to) => freeBusy(db, userId, from, to),
    insert: (ownerId, event) => insertEvent(db, ownerId, event),
    move: (ownerId, eventId, start, end) => moveEvent(db, ownerId, eventId, start, end),
    remove: (ownerId, eventId) => deleteEvent(db, ownerId, eventId),
  };
}

const hits = new Map<string, number[]>();

/** Basit, süreç içi istek sınırı. Birden fazla sunucu kopyasında ortak değildir. */
export async function rateLimited(bucket: string, limit = 8, windowMs = 10 * 60_000) {
  const head = await headers();
  const ip = head.get('x-real-ip') ?? head.get('x-forwarded-for')?.split(',')[0].trim() ?? 'yerel';
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  recent.push(now);
  hits.set(key, recent);
  return recent.length > limit;
}

/** Form hatasını aynı sayfada göstermek için. */
export function withMessage(path: string, key: 'hata' | 'tamam', message: string) {
  return `${path}${path.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(message)}`;
}
