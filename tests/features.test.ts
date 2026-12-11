// Elle randevu, görüşme sonucu, Google eşitlemesi, hatırlatma ve ekip takvimi.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openMemoryDb, type Db } from '../src/lib/db.ts';
import { addMember, createCompany, saveEventType, type User } from '../src/lib/admin.ts';
import { BookingError, createManualBooking, type CalendarPort, type EventType } from '../src/lib/booking.ts';
import { setOutcome } from '../src/lib/crm.ts';
import type { RemoteEvent } from '../src/lib/google.ts';
import type { Mail } from '../src/lib/mailer.ts';
import { channels } from '../src/lib/notify.ts';
import { purgePhoneNumbers, sendReminders, syncBookings } from '../src/lib/jobs.ts';
import { cancelTeamBooking, manualChoices, teamWeek } from '../src/lib/team.ts';

const HOUR = 3_600_000;
let db: Db;
let type: EventType;
let companyId: number;
let admin: User;
let member: User;
let other: User;

const guest = { name: 'Ali', email: 'ali@example.test', note: '' };
// Saniyesiz, gelecekte, birbirinden ayrık saatler.
const base = Math.ceil(Date.now() / HOUR) * HOUR;
const at = (hours: number) => base + hours * HOUR;

const calendar: CalendarPort = {
  required: true,
  freeBusy: async () => [{ start: at(300), end: at(301) }],
  insert: async (_owner, event) => ({ id: `etkinlik-${event.start.getTime()}`, meetUrl: 'https://meet.example.test/x' }),
  move: async () => {},
  remove: async () => {},
};

const book = async (start: number, port: CalendarPort | null = null) => {
  const { token } = await createManualBooking(db, port, { type, start, guest, hostIds: [member.id] });
  const [row] = await db.query('SELECT * FROM bookings WHERE token = $1', [token]);
  return row;
};
const reload = async (id: number) => (await db.query('SELECT * FROM bookings WHERE id = $1', [id]))[0];

before(async () => {
  db = await openMemoryDb();
  const company = await createCompany(db, 'Deneme');
  companyId = company.id;
  admin = await addMember(db, companyId, 'yonetici@example.test', 'Yönetici', 'admin');
  member = await addMember(db, companyId, 'uye@example.test', 'Üye', 'member');
  other = await addMember(db, companyId, 'diger@example.test', 'Diğer', 'member');
  const id = await saveEventType(db, companyId, {
    name: 'Görüşme', description: '', durationMin: 30, bufferMin: 0, minNoticeMin: 0, maxDays: 14,
    mode: 'single', locationKind: 'meet', locationDetail: '', hostIds: [member.id, other.id],
  });
  [type] = await db.query<EventType>('SELECT * FROM event_types WHERE id = $1', [id]);
  await db.query(
    `INSERT INTO calendar_connections (user_id, google_email, refresh_token, scopes) VALUES ($1,'uye@gmail.test','x',$2)`,
    [member.id, ''],
  );
});
after(() => db.close());

test('elle randevu çalışma saati dışında da açılır, çakışma ve Google doluluğu reddedilir', async () => {
  const row = await book(at(200));
  assert.equal(row.guest_name, 'Ali');
  assert.ok(row.contact_id);
  assert.equal(row.privacy_ack_at, null);
  await assert.rejects(book(at(200)), BookingError);
  await assert.rejects(book(at(-1)), BookingError);
  await assert.rejects(book(at(300), calendar), /dolu/);
  const forced = await createManualBooking(db, calendar, { type, start: at(300), guest, hostIds: [member.id], force: true });
  assert.equal(forced.syncFailed, false);
});

test('atanmamış kişiye elle randevu yazılamaz; üye yalnızca kendini seçebilir', async () => {
  await assert.rejects(createManualBooking(db, null, { type, start: at(210), guest, hostIds: [admin.id] }), BookingError);
  assert.deepEqual((await manualChoices(db, member)).map((c) => c.user_id), [member.id]);
  assert.equal((await manualChoices(db, admin)).length, 2);
});

test('görüşme sonucu yalnızca başlamış randevuya ve yetkili kişiye yazılır', async () => {
  const row = await book(at(220));
  await assert.rejects(setOutcome(db, member, row.id, 'geldi', ''));
  await db.query(`UPDATE bookings SET starts_at = now() - interval '1 hour', ends_at = now() - interval '30 minutes' WHERE id = $1`, [row.id]);
  await assert.rejects(setOutcome(db, other, row.id, 'geldi', ''));
  await assert.rejects(setOutcome(db, member, row.id, 'belki', ''));
  await setOutcome(db, member, row.id, 'gelmedi', ' aranacak ');
  assert.deepEqual([(await reload(row.id)).attendance, (await reload(row.id)).outcome_note], ['gelmedi', 'aranacak']);
  await setOutcome(db, admin, row.id, '', '');
  assert.equal((await reload(row.id)).attendance, null);
});

test('Google’da taşınan randevu güncellenir, silinen iptal edilir', async () => {
  const moved = await book(at(230), calendar);
  const removed = await book(at(240), calendar);
  const sync = (answers: Record<string, RemoteEvent>) =>
    syncBookings(db, async (_owner, id) => (id in answers ? answers[id] : 'skip'));
  await sync({
    [moved.google_event_id]: { start: at(232), end: at(232) + HOUR / 2, meetUrl: null },
    [removed.google_event_id]: null,
  });
  assert.equal(new Date((await reload(moved.id)).starts_at).getTime(), at(232));
  assert.equal((await reload(removed.id)).status, 'cancelled');
  // Boşalan saat yeniden alınabilir, taşınan saat kapanır.
  await book(at(240));
  await assert.rejects(book(at(232)), BookingError);
});

test('başka Google hesabı bağlanmışsa eski etkinlik "silindi" sayılmaz', async () => {
  const row = await book(at(250), calendar);
  await db.query(`UPDATE calendar_connections SET google_email = 'baska@gmail.test' WHERE user_id = $1`, [member.id]);
  await syncBookings(db, async () => null);
  assert.equal((await reload(row.id)).status, 'confirmed');
  await db.query(`UPDATE calendar_connections SET google_email = 'uye@gmail.test' WHERE user_id = $1`, [member.id]);
});

test('hatırlatma bir gün ve yarım saat önce birer kez gider; hata olursa yeniden denenir', async () => {
  await db.query(`UPDATE bookings SET status = 'cancelled'`);
  await db.query('UPDATE booking_hosts SET active = false');
  const row = await book(at(100), calendar);
  const sent: Mail[] = [];
  const send = async (mail: Mail) => void sent.push(mail);
  const run = (now: number) => sendReminders(db, send, now, 'https://kabumi.example');

  assert.equal(await run(at(70)), 0);
  assert.equal(await sendReminders(db, async () => { throw new Error('ağ'); }, at(80)), 0);
  assert.equal(await run(at(80)), 1);
  assert.equal(await run(at(80)), 0);
  assert.equal(await run(at(99.5)), 1);
  assert.equal(await run(at(99.6)), 0);
  assert.equal(sent[0].to, 'ali@example.test');
  assert.match(sent[0].text, /meet\.example\.test/);
  assert.ok(sent[0].text.includes(`https://kabumi.example/randevu/${row.token}`));
});

test('son 24 saat içinde alınan randevuya gün öncesi hatırlatması gitmez', async () => {
  await book(at(5), calendar);
  assert.equal(await sendReminders(db, async () => {}, Date.now()), 0);
});

test('ekip takviminde üye başkasının ziyaretçisini göremez', async () => {
  const row = await book(at(400));
  const view = async (user: User) =>
    (await teamWeek(db, user, new Date(at(399)), new Date(at(401)))).find((b) => b.id === row.id)!;
  assert.equal((await view(member)).guest_name, 'Ali');
  assert.equal((await view(admin)).guest_name, 'Ali');
  assert.equal((await view(other)).guest_name, null);
  const outsider = { ...other, id: 999999, email: 'yok@example.test' };
  assert.equal((await teamWeek(db, outsider, new Date(at(399)), new Date(at(401)))).length, 0);
});

test('randevuyu kişinin kendisi veya şirket yöneticisi iptal eder, başka üye edemez', async () => {
  const own = await book(at(500), calendar);
  const managed = await book(at(510), calendar);
  const removed: string[] = [];
  const port: CalendarPort = { ...calendar, remove: async (_owner, id) => void removed.push(id) };
  await assert.rejects(cancelTeamBooking(db, port, other, own.id), /yetkiniz yok/);
  assert.equal((await reload(own.id)).status, 'confirmed');
  await cancelTeamBooking(db, port, member, own.id);
  await cancelTeamBooking(db, port, admin, managed.id);
  assert.equal((await reload(own.id)).status, 'cancelled');
  assert.equal((await reload(managed.id)).status, 'cancelled');
  assert.deepEqual(removed, [own.google_event_id, managed.google_event_id]);
});

test('telefon görüşme bitince veya iptalde silinir, yaklaşan görüşmede ve elle eklenende kalır', async () => {
  const [{ company_id }] = await db.query('SELECT company_id FROM bookings LIMIT 1');
  const add = async (email: string) =>
    (await db.query("INSERT INTO contacts (company_id, email, first_name, phone) VALUES ($1, $2, 'X', '05321234567') RETURNING id", [company_id, email]))[0].id;
  const [past, upcoming, manual] = [await add('gecmis@example.test'), await add('gelecek@example.test'), await add('elle@example.test')];
  const first = await book(at(700));
  const second = await book(at(900));
  await db.query('UPDATE bookings SET contact_id = $1 WHERE id = $2', [past, first.id]);
  await db.query('UPDATE bookings SET contact_id = $1 WHERE id = $2', [upcoming, second.id]);
  await purgePhoneNumbers(db, new Date(at(800)));
  const phone = async (id: number) => (await db.query('SELECT phone FROM contacts WHERE id = $1', [id]))[0].phone;
  assert.equal(await phone(past), '');
  assert.equal(await phone(upcoming), '05321234567');
  assert.equal(await phone(manual), '05321234567');
});

test('izin verene görüşmeden 30 dakika önce WhatsApp da gider, bir kez', async () => {
  const row = await book(at(600));
  await db.query("UPDATE bookings SET guest_phone = '05321234567', whatsapp_ok_at = now() WHERE id = $1", [row.id]);
  const to: string[] = [];
  const { whatsappReady, whatsapp } = channels;
  channels.whatsappReady = () => true;
  channels.whatsapp = async (phone: string) => void to.push(phone);
  const soon = at(600) - 29 * 60_000;
  await sendReminders(db, async () => {}, soon, 'https://kabumi.example');
  await sendReminders(db, async () => {}, soon + 60_000, 'https://kabumi.example');
  Object.assign(channels, { whatsappReady, whatsapp });
  assert.deepEqual(to, ['905321234567']);
});
