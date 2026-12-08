// Kişisel yapılacaklar. Her sorgu kullanıcıyla sınırlıdır: kimse başkasının listesini göremez, değiştiremez.
import type { Db } from './db.ts';

export type Todo = { id: number; title: string; day: string; done: boolean };

/** Bitmemiş işlerin tamamı ve bugün bitirilenler. `today` kullanıcının saat dilimindeki gündür (YYYY-MM-DD). */
export function listTodos(db: Db, userId: number, today: string, zone: string) {
  return db.query<Todo>(
    `SELECT id, title, to_char(day, 'YYYY-MM-DD') AS day, done_at IS NOT NULL AS done FROM todos
      WHERE user_id = $1 AND (done_at IS NULL OR (done_at AT TIME ZONE $3)::date = $2::date)
      ORDER BY (done_at IS NOT NULL), day, id`,
    [userId, today, zone],
  );
}

/** Boş başlık yok sayılır; tarih geçersizse bugün yazılır. */
export async function addTodo(db: Db, userId: number, title: string, day: string, today: string) {
  const text = title.trim().slice(0, 200);
  if (!text) return;
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(day) && new Date(`${day}T00:00:00Z`).toJSON()?.startsWith(day);
  await db.query('INSERT INTO todos (user_id, title, day) VALUES ($1, $2, $3)', [userId, text, valid ? day : today]);
}

export async function toggleTodo(db: Db, userId: number, id: number) {
  await db.query('UPDATE todos SET done_at = CASE WHEN done_at IS NULL THEN now() END WHERE id = $1 AND user_id = $2', [id || 0, userId]);
}

export async function removeTodo(db: Db, userId: number, id: number) {
  await db.query('DELETE FROM todos WHERE id = $1 AND user_id = $2', [id || 0, userId]);
}
