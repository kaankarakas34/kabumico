import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { openMemoryDb, type Db } from '../src/lib/db.ts';
import { ensureUser } from '../src/lib/admin.ts';
import { checkLogin, setPassword } from '../src/lib/password.ts';

let db: Db;
const secret = () => randomBytes(12).toString('base64url');
const initial = secret();

before(async () => {
  db = await openMemoryDb();
  process.env.SUPER_ADMIN_EMAILS = 'patron@example.test';
  process.env.SUPER_ADMIN_PASSWORD = initial;
});
after(() => db.close());

test('doğru şifre girer, yanlış şifre ve bilinmeyen e-posta giremez', async () => {
  const user = await ensureUser(db, 'kisi@example.test', 'Kişi');
  const password = secret();
  assert.equal(await checkLogin(db, 'kisi@example.test', ''), null); // şifre atanmadan giriş yok
  await setPassword(db, user.id, password);
  assert.equal((await checkLogin(db, 'KISI@example.test ', password))?.id, user.id);
  assert.equal(await checkLogin(db, 'kisi@example.test', secret()), null);
  assert.equal(await checkLogin(db, 'yok@example.test', password), null);
  const [row] = await db.query('SELECT password_hash FROM users WHERE id = $1', [user.id]);
  assert.ok(!String(row.password_hash).includes(password));
});

test('ilk şifre yalnızca süper admine ve kendi şifresi yokken geçerli', async () => {
  await ensureUser(db, 'diger@example.test', 'Diğer');
  assert.equal(await checkLogin(db, 'diger@example.test', initial), null);
  const boss = (await checkLogin(db, 'patron@example.test', initial))!;
  assert.ok(boss);
  const own = secret();
  await setPassword(db, boss.id, own);
  assert.equal(await checkLogin(db, 'patron@example.test', initial), null);
  assert.ok(await checkLogin(db, 'patron@example.test', own));
});

test('kısa şifre reddedilir; 5 hatalı denemeden sonra hesap geçici kilitlenir', async () => {
  const user = await ensureUser(db, 'kilit@example.test', 'Kilit');
  await assert.rejects(setPassword(db, user.id, 'kisa'), /en az/);
  const password = secret();
  await setPassword(db, user.id, password);
  for (let i = 0; i < 5; i++) assert.equal(await checkLogin(db, 'kilit@example.test', secret()), null);
  await assert.rejects(checkLogin(db, 'kilit@example.test', password), /15 dakika/);
});
