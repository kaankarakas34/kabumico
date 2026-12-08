// Hesap istekleri. İstek, süper admin onaylayana kadar yalnızca signup_requests tablosunda durur;
// kullanıcı değildir, giriş yapamaz ve hiçbir listede kişi olarak görünmez.
import type { Db } from './db.ts';
import { ensureUser, InputError, isSuperAdmin } from './admin.ts';
import { hashPassword, MIN_LENGTH } from './password.ts';

const MAX_PENDING = 100;

export type SignupRequest = { id: number; email: string; name: string; created_at: Date; existing: boolean };

/**
 * İstek açar. E-posta zaten hesaplıysa veya bekleyen isteği varsa sessizce hiçbir şey yapmaz:
 * dışarıdan hangi adreslerin kayıtlı olduğu anlaşılmaz ve ilk isteğin şifresi sonradan değiştirilemez.
 */
export async function requestAccount(db: Db, name: string, email: string, password: string) {
  const cleanName = name.trim().slice(0, 80);
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanName) throw new InputError('Ad soyad gerekli.');
  if (cleanEmail.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) throw new InputError('E-posta geçersiz.');
  if (password.length < MIN_LENGTH || password.length > 200) throw new InputError(`Şifre en az ${MIN_LENGTH} karakter olmalı.`);
  const [{ count }] = await db.query<{ count: number }>('SELECT count(*)::int AS count FROM signup_requests');
  if (count >= MAX_PENDING) throw new InputError('Şu anda yeni istek alınamıyor. Yöneticinize haber verin.');

  // Özet her durumda hesaplanır; yanıt süresi adresin kayıtlı olup olmadığını ele vermez.
  const hash = await hashPassword(password);
  if (isSuperAdmin({ email: cleanEmail })) return;
  const [user] = await db.query("SELECT 1 FROM users WHERE email = $1 AND password_hash <> ''", [cleanEmail]);
  if (user) return;
  await db.query(
    'INSERT INTO signup_requests (email, name, password_hash) VALUES ($1,$2,$3) ON CONFLICT (email) DO NOTHING',
    [cleanEmail, cleanName, hash],
  );
}

/** `existing`: bu adres daha önce şirkete eklenmiş ama şifresi olmayan bir kişi. */
export const pendingRequests = (db: Db) =>
  db.query<SignupRequest>(
    `SELECT r.id, r.email, r.name, r.created_at, EXISTS (SELECT 1 FROM users u WHERE u.email = r.email) AS existing
       FROM signup_requests r ORDER BY r.created_at`,
  );

/** Yetki denetimi çağırana aittir (yalnızca süper admin). Şirket seçildiyse kişi üye olarak eklenir. */
export async function approveRequest(db: Db, id: number, companyId?: number) {
  const [request] = await db.query<{ email: string; name: string; password_hash: string }>(
    'SELECT email, name, password_hash FROM signup_requests WHERE id = $1',
    [id],
  );
  if (!request) throw new InputError('Bu istek artık yok.');
  if (companyId && !(await db.query('SELECT 1 FROM companies WHERE id = $1', [companyId])).length) {
    throw new InputError('Şirket bulunamadı.');
  }
  const user = await ensureUser(db, request.email, request.name);
  // Bu arada şifre verilmişse üzerine yazılmaz.
  await db.query("UPDATE users SET password_hash = $1 WHERE id = $2 AND password_hash = ''", [request.password_hash, user.id]);
  if (companyId) {
    await db.query(
      "INSERT INTO memberships (company_id, user_id, role) VALUES ($1,$2,'member') ON CONFLICT (company_id, user_id) DO NOTHING",
      [companyId, user.id],
    );
  }
  await db.query('DELETE FROM signup_requests WHERE id = $1', [id]);
  return user;
}

export async function rejectRequest(db: Db, id: number) {
  await db.query('DELETE FROM signup_requests WHERE id = $1', [id]);
}
