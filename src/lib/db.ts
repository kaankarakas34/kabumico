import { SCHEMA } from './schema.ts';

export type Query = <T = any>(sql: string, params?: unknown[]) => Promise<T[]>;
export type Db = {
  query: Query;
  tx: <T>(fn: (query: Query) => Promise<T>) => Promise<T>;
  close: () => Promise<void>;
};

async function openEmbedded(dir?: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  const { btree_gist } = await import('@electric-sql/pglite/contrib/btree_gist');
  if (dir) (await import('node:fs')).mkdirSync(dir, { recursive: true });
  const pg = await PGlite.create({ dataDir: dir, extensions: { btree_gist } });
  await pg.exec(SCHEMA);
  return {
    query: async (sql, params) => (await pg.query(sql, params as any[])).rows as any[],
    tx: (fn) =>
      pg.transaction((t) => fn(async (sql, params) => (await t.query(sql, params as any[])).rows as any[])) as any,
    close: () => pg.close(),
  };
}

async function openServer(url: string): Promise<Db> {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  await pool.query(SCHEMA);
  return {
    query: async (sql, params) => (await pool.query(sql, params as any[])).rows,
    tx: async (fn) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(async (sql, params) => (await client.query(sql, params as any[])).rows);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

/** Test için bellekte çalışan veritabanı. */
export const openMemoryDb = () => openEmbedded();

const store = globalThis as unknown as { __db?: Promise<Db> };

export function getDb(): Promise<Db> {
  if (!store.__db) {
    const url = process.env.DATABASE_URL;
    if (!url && process.env.VERCEL) throw new Error('Canlıda DATABASE_URL zorunludur.');
    store.__db = url ? openServer(url) : openEmbedded('.data/pg');
    store.__db.catch(() => (store.__db = undefined));
  }
  return store.__db;
}
