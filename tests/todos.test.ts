import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openMemoryDb, type Db } from '../src/lib/db.ts';
import { addTodo, listTodos, removeTodo, toggleTodo } from '../src/lib/todos.ts';

let db: Db;
let me: number;
let other: number;
const zone = 'Europe/Istanbul';
const today = new Date().toLocaleDateString('en-CA', { timeZone: zone });

before(async () => {
  db = await openMemoryDb();
  const add = async (n: string) =>
    (await db.query("INSERT INTO users (email, name, slug) VALUES ($1, $2, $2) RETURNING id", [`${n}@example.test`, n]))[0]!.id as number;
  me = await add('ben');
  other = await add('baska');
});
after(async () => db.close?.());

test('iş eklenir, işaretlenir; boş başlık eklenmez, bozuk tarih bugüne yazılır', async () => {
  await addTodo(db, me, '   ', today, today);
  await addTodo(db, me, ' Teklif gönder ', '2026-02-31', today);
  let [todo, ...rest] = await listTodos(db, me, today, zone);
  assert.equal(rest.length, 0);
  assert.deepEqual([todo!.title, todo!.day, todo!.done], ['Teklif gönder', today, false]);
  await toggleTodo(db, me, todo!.id);
  [todo] = await listTodos(db, me, today, zone);
  assert.equal(todo!.done, true);
  // Başka bir günde bakıldığında bitmiş iş listeden düşer.
  assert.equal((await listTodos(db, me, '2030-01-01', zone)).length, 0);
});

test('başkasının işi görülmez, değiştirilmez, silinmez', async () => {
  await addTodo(db, other, 'Gizli iş', today, today);
  const [theirs] = await listTodos(db, other, today, zone);
  assert.ok(!(await listTodos(db, me, today, zone)).some((t) => t.id === theirs!.id));
  await toggleTodo(db, me, theirs!.id);
  await removeTodo(db, me, theirs!.id);
  assert.deepEqual((await listTodos(db, other, today, zone)).map((t) => t.done), [false]);
});
