import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openMemoryDb, serverConfig, type Db } from '../src/lib/db.ts';
import { SCHEMA } from '../src/lib/schema.ts';
import { GET } from '../src/app/api/cron/route.ts';

test('her tabloda RLS açık ve şema ikinci kez de uygulanabiliyor', async () => {
  const db = await openMemoryDb();
  const open = await db.query(
    `SELECT relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity`,
  );
  assert.deepEqual(open, []);
  // Sunucu veritabanında şema her açılışta yeniden çalışır.
  for (const statement of SCHEMA.match(/ALTER TABLE \w+ ENABLE ROW LEVEL SECURITY;/g)!) await db.query(statement);
  await db.close();
});

test('Supabase adresi sertifikasız kabul edilmez; sertifika verilince doğrulama açık kalır', () => {
  const url = 'postgresql://u:p@x.pooler.supabase.com:6543/postgres?sslmode=require';
  assert.throws(() => serverConfig(url), /DATABASE_CA/);
  const config = serverConfig(url, 'BEGIN\\nEND');
  assert.ok(!config.connectionString.includes('sslmode'));
  assert.deepEqual(config.ssl, { ca: 'BEGIN\nEND', rejectUnauthorized: true });
  assert.deepEqual(serverConfig('postgresql://u:p@localhost:5432/db'), { connectionString: 'postgresql://u:p@localhost:5432/db' });
});

test('cron adresi anahtarsız veya yanlış anahtarla kapalı', async () => {
  const call = async (header?: string) =>
    (await GET(new Request('http://x/api/cron', { headers: header ? { authorization: header } : {} }))).status;
  delete process.env.CRON_SECRET;
  delete process.env.GOOGLE_CLIENT_ID;
  assert.equal(await call('Bearer '), 401);
  process.env.CRON_SECRET = 'deneme-anahtari-0123456789';
  assert.equal(await call(), 401);
  assert.equal(await call('Bearer yanlis'), 401);
  // İş çalışırken yerel dosya veritabanı yerine bellekteki veritabanı kullanılsın.
  const store = globalThis as unknown as { __db?: Promise<Db> };
  const memory = openMemoryDb();
  store.__db = memory;
  assert.equal(await call('Bearer deneme-anahtari-0123456789'), 200);
  await (await memory).close();
  store.__db = undefined;
  delete process.env.CRON_SECRET;
});
