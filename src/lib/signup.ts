// Hesap istekleri. İstek, süper admin onaylayana kadar yalnızca signup_requests tablosunda durur;
// kullanıcı değildir, giriş yapamaz ve hiçbir listede kişi olarak görünmez.
import type { Db } from './db.ts';
import { ensureUser, InputError, isSuperAdmin, removeMember } from './admin.ts';
import { hashPassword, MIN_LENGTH } from './password.ts';

const MAX_PENDING = 100;

export type SignupRequest = { id: number; email: string; name: string; created_at: Date; existing: boolean; verified: boolean };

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

/**
 * Google ile gelen istek: adresin sahibi Google'da doğrulanmıştır. Aynı adrese daha önce şifreyle
 * açılmış doğrulanmamış bir istek varsa onun yerine geçer ve o şifre silinir.
 */
export async function requestWithGoogle(db: Db, name: string, email: string) {
  const cleanEmail = email.trim().toLowerCase();
  const [{ count }] = await db.query<{ count: number }>('SELECT count(*)::int AS count FROM signup_requests WHERE email <> $1', [cleanEmail]);
  if (count >= MAX_PENDING) throw new InputError('Şu anda yeni istek alınamıyor. Yöneticinize haber verin.');
  await db.query(
    `INSERT INTO signup_requests (email, name, password_hash, verified) VALUES ($1,$2,'',true)
     ON CONFLICT (email) DO UPDATE SET name = excluded.name, password_hash = '', verified = true`,
    [cleanEmail, name.trim().slice(0, 80) || cleanEmail.split('@')[0]],
  );
}

/** `existing`: bu adres daha önce şirkete eklenmiş ama şifresi olmayan bir kişi. */
export const pendingRequests = (db: Db) =>
  db.query<SignupRequest>(
    `SELECT r.id, r.email, r.name, r.created_at, r.verified, EXISTS (SELECT 1 FROM users u WHERE u.email = r.email) AS existing
       FROM signup_requests r ORDER BY r.created_at`,
  );

/** Yetki denetimi çağırana aittir (yalnızca süper admin). Seçilen şirketlere kişi üye olarak eklenir. */
export async function approveRequest(db: Db, id: number, companyIds: number[] = []) {
  const [request] = await db.query<{ email: string; name: string; password_hash: string }>(
    'SELECT email, name, password_hash FROM signup_requests WHERE id = $1',
    [id],
  );
  if (!request) throw new InputError('Bu istek artık yok.');
  const companies = await db.query<{ id: number }>('SELECT id FROM companies');
  if (companyIds.some((c) => !companies.some((known) => known.id === c))) throw new InputError('Şirket bulunamadı.');
  const user = await ensureUser(db, request.email, request.name);
  // Bu arada şifre verilmişse üzerine yazılmaz.
  await db.query("UPDATE users SET password_hash = $1 WHERE id = $2 AND password_hash = ''", [request.password_hash, user.id]);
  for (const companyId of companyIds) {
    await db.query(
      "INSERT INTO memberships (company_id, user_id, role) VALUES ($1,$2,'member') ON CONFLICT (company_id, user_id) DO NOTHING",
      [companyId, user.id],
    );
  }
  await db.query('DELETE FROM signup_requests WHERE id = $1', [id]);
  return user;
}

export type Role = 'none' | 'member' | 'admin';

/** Bir kişinin şirket erişimini yazar. Yetki denetimi çağırana aittir (yalnızca süper admin). */
export async function setAccess(db: Db, userId: number, roles: { companyId: number; role: Role }[]) {
  if (!(await db.query('SELECT 1 FROM users WHERE id = $1', [userId])).length) throw new InputError('Kişi bulunamadı.');
  for (const { companyId, role } of roles) {
    if (role === 'none') await removeMember(db, companyId, userId);
    else if (role === 'member' || role === 'admin') {
      await db.query(
        `INSERT INTO memberships (company_id, user_id, role) SELECT id, $2, $3 FROM companies WHERE id = $1
         ON CONFLICT (company_id, user_id) DO UPDATE SET role = excluded.role`,
        [companyId, userId, role],
      );
    }
  }
}

export async function rejectRequest(db: Db, id: number) {
  await db.query('DELETE FROM signup_requests WHERE id = $1', [id]);
}
