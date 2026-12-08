import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openMemoryDb, type Db } from '../src/lib/db.ts';
import { createCompany, ensureUser } from '../src/lib/admin.ts';
import { checkLogin, setPassword } from '../src/lib/password.ts';
import { approveRequest, pendingRequests, rejectRequest, requestAccount, requestWithGoogle, setAccess } from '../src/lib/signup.ts';

let db: Db;
before(async () => {
  process.env.SUPER_ADMIN_EMAILS = 'patron@example.test';
  db = await openMemoryDb();
});
after(async () => db.close());

const PASS = 'deneme-sifresi-1';

test('istek onaylanana kadar giriş yok; onaylanınca seçilen şirkete üye olarak girer', async () => {
  const company = await createCompany(db, 'Kayıt Şirketi');
  await requestAccount(db, ' Yeni Kişi ', 'Yeni@Example.test', PASS);
  assert.equal((await db.query('SELECT 1 FROM users WHERE email = $1', ['yeni@example.test'])).length, 0);
  await assert.rejects(checkLogin(db, 'yeni@example.test', PASS), /onayı bekliyor/);
  assert.equal(await checkLogin(db, 'yeni@example.test', 'yanlis-sifre-123'), null);

  const [request] = await pendingRequests(db);
  const user = await approveRequest(db, request!.id, [company.id]);
  assert.equal((await checkLogin(db, 'yeni@example.test', PASS))?.id, user.id);
  const [membership] = await db.query('SELECT role FROM memberships WHERE user_id = $1', [user.id]);
  assert.equal(membership.role, 'member');
  assert.equal((await pendingRequests(db)).length, 0);
  await assert.rejects(approveRequest(db, request!.id), /artık yok/);
});

test('var olan hesap, süper admin adresi ve ikinci istek hiçbir şeyi değiştirmez; ret isteği siler', async () => {
  const known = await ensureUser(db, 'eski@example.test', 'Eski');
  await setPassword(db, known.id, 'eski-sifre-12345');
  await requestAccount(db, 'Taklit', 'eski@example.test', PASS);
  await requestAccount(db, 'Taklit', 'patron@example.test', PASS);
  assert.equal((await pendingRequests(db)).length, 0);

  await requestAccount(db, 'İlk', 'iki@example.test', PASS);
  await requestAccount(db, 'İkinci', 'iki@example.test', 'baska-sifre-12345');
  const [request, ...rest] = await pendingRequests(db);
  assert.deepEqual([request!.name, rest.length], ['İlk', 0]);
  await assert.rejects(checkLogin(db, 'iki@example.test', PASS), /onayı bekliyor/);
  await rejectRequest(db, request!.id);
  assert.equal(await checkLogin(db, 'iki@example.test', PASS), null);

  await assert.rejects(requestAccount(db, 'Kısa', 'kisa@example.test', '123456'), /en az/);
});

test('Google isteği doğrulanmamış şifreli isteğin yerine geçer; erişim sonradan değiştirilir', async () => {
  await requestAccount(db, 'Sahte', 'g@example.test', PASS);
  await requestWithGoogle(db, 'Gerçek Kişi', 'G@example.test');
  const [request] = await pendingRequests(db);
  assert.deepEqual([request!.name, request!.verified], ['Gerçek Kişi', true]);
  assert.equal(await checkLogin(db, 'g@example.test', PASS), null);

  const company = await createCompany(db, 'Erişim Şirketi');
  const user = await approveRequest(db, request!.id);
  assert.equal(await checkLogin(db, 'g@example.test', PASS), null);
  const roles = async () => (await db.query('SELECT role FROM memberships WHERE user_id = $1', [user.id])).map((r) => r.role);
  await setAccess(db, user.id, [{ companyId: company.id, role: 'admin' }]);
  assert.deepEqual(await roles(), ['admin']);
  await setAccess(db, user.id, [{ companyId: company.id, role: 'none' }]);
  assert.deepEqual(await roles(), []);
});
