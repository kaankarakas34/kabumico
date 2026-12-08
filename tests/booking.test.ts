import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openMemoryDb, type Db } from '../src/lib/db.ts';
import { addMember, companyAccess, createCompany, saveEventType } from '../src/lib/admin.ts';
import {
  BookingError,
  cancelBooking,
  createBooking,
  effectiveMode,
  listSlots,
  rescheduleBooking,
  type CalendarPort,
  type EventType,
} from '../src/lib/booking.ts';

let db: Db;
let e4n: EventType;
let phro: EventType;
let shared: number;
const guest = { name: 'Ayşe', email: 'ayse@example.test', note: '' };

async function typeFor(companyName: string, hostIds: (companyId: number) => Promise<number[]>, mode = 'single') {
  const company = await createCompany(db, companyName);
  const id = await saveEventType(db, company.id, {
    name: 'Görüşme',
    description: '',
    durationMin: 30,
    bufferMin: 0,
    minNoticeMin: 0,
    maxDays: 14,
    mode,
    locationKind: 'meet',
    locationDetail: '',
    hostIds: await hostIds(company.id),
  });
  const [type] = await db.query<EventType>('SELECT * FROM event_types WHERE id = $1', [id]);
  return type;
}

before(async () => {
  db = await openMemoryDb();
  const join = async (companyId: number) => {
    const user = await addMember(db, companyId, 'ortak@example.test', 'Ortak Kişi', 'member');
    shared = user.id;
    return [user.id];
  };
  e4n = await typeFor('E4N', join);
  phro = await typeFor('Phronarch', join);
});
after(() => db.close());

test('bir şirketten alınan saat aynı kişinin diğer şirketinde de kapanır', async () => {
  const [slot] = await listSlots(db, null, e4n);
  await createBooking(db, null, { type: e4n, start: slot.start, guest });
  const other = await listSlots(db, null, phro);
  assert.ok(!other.some((s) => s.start === slot.start));
});

test('aynı saate iki eş zamanlı istekten yalnızca biri geçer', async () => {
  const [slot] = await listSlots(db, null, e4n);
  const results = await Promise.allSettled([
    createBooking(db, null, { type: e4n, start: slot.start, guest }),
    createBooking(db, null, { type: phro, start: slot.start, guest }),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const failed = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
  assert.ok(failed.reason instanceof BookingError);
});

test('veritabanı kısıtı çakışan kaydı tek başına da reddeder', async () => {
  const [row] = await db.query('SELECT booking_id, lower(during) AS s, upper(during) AS e FROM booking_hosts LIMIT 1');
  const [other] = await db.query('SELECT id FROM bookings WHERE id <> $1 LIMIT 1', [row.booking_id]);
  await assert.rejects(
    db.query('UPDATE booking_hosts SET during = tstzrange($1,$2) WHERE booking_id = $3', [row.s, row.e, other.id]),
    { code: '23P01' },
  );
});

test('erteleme eski saati açar, iptal yeni saati açar', async () => {
  const [first, second] = await listSlots(db, null, e4n);
  const { token } = await createBooking(db, null, { type: e4n, start: first.start, guest });
  const [booking] = await db.query('SELECT id FROM bookings WHERE token = $1', [token]);
  const has = async (start: number) => (await listSlots(db, null, e4n)).some((s) => s.start === start);

  await rescheduleBooking(db, null, { bookingId: booking.id, type: e4n, start: second.start });
  assert.equal(await has(first.start), true);
  assert.equal(await has(second.start), false);

  await cancelBooking(db, null, booking.id);
  assert.equal(await has(second.start), true);
});

test('Google okunamazsa veya takvim bağlı değilse saat açılmaz', async () => {
  const port: CalendarPort = {
    required: true,
    freeBusy: async () => {
      throw new Error('kapalı');
    },
    insert: async () => ({ id: 'x', meetUrl: null }),
    move: async () => {},
    remove: async () => {},
  };
  assert.deepEqual(await listSlots(db, port, e4n), []);
  await db.query(`INSERT INTO calendar_connections (user_id, google_email, refresh_token) VALUES ($1,'a@b.test','x')`, [
    shared,
  ]);
  assert.deepEqual(await listSlots(db, port, e4n), []);
  await db.query('DELETE FROM calendar_connections');
});

test('sırayla dağıtım randevuyu az yüklü kişiye verir', async () => {
  let ids: number[] = [];
  const type = await typeFor(
    'Overseas Marketing',
    async (companyId) => {
      const a = await addMember(db, companyId, 'a@example.test', 'A', 'member');
      const b = await addMember(db, companyId, 'b@example.test', 'B', 'member');
      return (ids = [a.id, b.id]);
    },
    'round_robin',
  );
  const [s1, s2] = await listSlots(db, null, type);
  await createBooking(db, null, { type, start: s1.start, guest });
  await createBooking(db, null, { type, start: s2.start, guest });
  const rows = await db.query('SELECT DISTINCT user_id FROM booking_hosts WHERE user_id = ANY($1::int[])', [ids]);
  assert.equal(rows.length, 2);
});

test('bir şirketin yöneticisi diğer şirkete erişemez', async () => {
  const [company] = await db.query('SELECT id FROM companies WHERE slug = $1', ['e4n']);
  const user = await addMember(db, company.id, 'yonetici@example.test', 'Y', 'admin');
  assert.equal((await companyAccess(db, user, 'e4n'))?.role, 'admin');
  assert.equal(await companyAccess(db, user, 'phronarch'), null);
});

test('4 kişilik ekipte aynı saate 4 randevu alınır, her biri başka kişiye gider, 5. reddedilir', async () => {
  let ids: number[] = [];
  const type = await typeFor(
    'Dört Kişilik',
    async (companyId) => {
      ids = [];
      for (const n of [1, 2, 3, 4]) {
        ids.push((await addMember(db, companyId, `ekip${n}@example.test`, `Ekip ${n}`, 'member')).id);
      }
      return ids;
    },
    'round_robin',
  );
  const [slot] = await listSlots(db, null, type);
  for (let i = 0; i < 4; i++) await createBooking(db, null, { type, start: slot.start, guest });
  const rows = await db.query('SELECT DISTINCT user_id FROM booking_hosts WHERE user_id = ANY($1::int[])', [ids]);
  assert.equal(rows.length, 4);
  assert.ok(!(await listSlots(db, null, type)).some((s) => s.start === slot.start));
  await assert.rejects(createBooking(db, null, { type, start: slot.start, guest }), BookingError);
});

test('dağıtım ayarı etkin modu belirler, ortak toplantı değişmez', () => {
  assert.equal(effectiveMode('single', 'auto'), 'round_robin');
  assert.equal(effectiveMode('round_robin', 'choose'), 'single');
  assert.equal(effectiveMode('collective', 'auto'), 'collective');
});
