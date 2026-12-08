// E-posta + şifre girişi. Şifreler yalnızca scrypt özeti olarak saklanır.
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Db } from './db.ts';
import { ensureUser, InputError, isSuperAdmin, type User } from './admin.ts';
import { sha256 } from './crypto.ts';

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;
export const MIN_LENGTH = 10;

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('base64')}$${(await derive(password, salt, 64)).toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [kind, salt, hash] = stored.split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = await derive(password, Buffer.from(salt, 'base64'), expected.length);
  return timingSafeEqual(actual, expected);
}

/** Şifreyi yazar ve kişinin açık tüm oturumlarını kapatır. Yetki denetimi çağırana aittir. */
export async function setPassword(db: Db, userId: number, password: string) {
  if (password.length < MIN_LENGTH || password.length > 200) {
    throw new InputError(`Şifre en az ${MIN_LENGTH} karakter olmalı.`);
  }
  await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [await hashPassword(password), userId]);
  await db.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
}

// Hesap başına deneme sınırı (süreç içi). IP sınırından bağımsızdır.
const MAX_FAILS = 5;
const WINDOW_MS = 15 * 60_000;
const fails = new Map<string, number[]>();
let dummy: Promise<string> | undefined;

/** Doğruysa kullanıcıyı, değilse null döner. Hangi bilginin yanlış olduğu söylenmez. */
export async function checkLogin(db: Db, email: string, password: string): Promise<User | null> {
  const clean = email.trim().toLowerCase();
  const recent = (fails.get(clean) ?? []).filter((t) => Date.now() - t < WINDOW_MS);
  if (recent.length >= MAX_FAILS) throw new InputError('Çok fazla hatalı deneme. 15 dakika sonra tekrar deneyin.');
  // Denemeyi baştan sayar; aynı anda gelen istekler sınırı aşamaz.
  fails.set(clean, [...recent, Date.now()]);

  let [user] = await db.query<User & { password_hash: string }>('SELECT * FROM users WHERE email = $1', [clean]);
  let ok = false;
  if (user?.password_hash) {
    ok = await verifyPassword(password, user.password_hash);
  } else {
    // İlk kurulum: şifresi henüz olmayan süper admin, ortam değişkenindeki şifreyle girer.
    const initial = process.env.SUPER_ADMIN_PASSWORD ?? '';
    if (initial.length >= MIN_LENGTH && isSuperAdmin({ email: clean }) && sha256(password) === sha256(initial)) {
      await ensureUser(db, clean, 'Yönetici');
      [user] = await db.query<User & { password_hash: string }>('SELECT * FROM users WHERE email = $1', [clean]);
      ok = true;
    } else {
      // Hesap yokken de aynı süre harcanır; e-postanın kayıtlı olup olmadığı anlaşılmaz.
      const [pending] = await db.query<{ password_hash: string }>('SELECT password_hash FROM signup_requests WHERE email = $1', [clean]);
      const matches = await verifyPassword(password, pending?.password_hash || (await (dummy ??= hashPassword('yok'))));
      // Bu bilgi yalnızca isteğin şifresini bilene verilir.
      if (pending?.password_hash && matches) throw new InputError('Hesabınız yönetici onayı bekliyor.');
    }
  }
  if (!ok) return null;
  fails.delete(clean);
  return user;
}
