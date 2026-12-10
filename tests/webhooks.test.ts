import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { openMemoryDb, type Db } from '../src/lib/db.ts';
import { addMember, createCompany, saveEventType } from '../src/lib/admin.ts';
import { cancelBooking, createBooking, listSlots, rescheduleBooking, type EventType } from '../src/lib/booking.ts';
import {
  checkWebhookUrl,
  deliverWebhooks,
  readWebhookSecret,
  recentWebhooks,
  retryWebhook,
  saveWebhook,
  sendPing,
  signBody,
  transport,
  type Post,
} from '../src/lib/webhooks.ts';

let db: Db;
let type: EventType;
let companyId: number;
let plain: EventType;
let sent: { url: string; headers: Record<string, string>; body: any; raw: string }[] = [];
let status = 200;
const guest = { name: 'Ayşe Yılmaz', lastName: '', email: 'ayse@example.test', note: 'Merhaba', phone: '0555', organization: 'Acme' };

const fake: Post = async (url, headers, raw) => {
  sent.push({ url, headers, body: JSON.parse(raw), raw });
  return status;
};

async function makeType(name: string) {
  const company = await createCompany(db, name);
  const user = await addMember(db, company.id, `${name.toLowerCase()}@example.test`, `${name} Kişi`, 'member');
  const id = await saveEventType(db, company.id, {
    name: 'Görüşme', description: '', durationMin: 30, bufferMin: 0, minNoticeMin: 0, maxDays: 14, mode: 'single',
    locationKind: 'meet', locationDetail: '', hostIds: [user.id],
  });
  const [row] = await db.query<EventType>('SELECT * FROM event_types WHERE id = $1', [id]);
  return { company, row };
}

before(async () => {
  process.env.TOKEN_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  db = await openMemoryDb();
  const e4n = await makeType('Webhookluşirket');
  type = e4n.row;
  companyId = e4n.company.id;
  plain = (await makeType('Webhooksuz')).row;
  await saveWebhook(db, companyId, 'https://e4n.example.test/api/kabumi');
  transport.post = fake;
});
after(() => db.close());
beforeEach(() => {
  sent = [];
  status = 200;
});

test('adres kuralları: üretimde yalnızca herkese açık https alan adı', () => {
  const env = process.env as Record<string, string>;
  const old = env.NODE_ENV;
  env.NODE_ENV = 'production';
  try {
    assert.equal(checkWebhookUrl(' https://e4n.com/api/x '), 'https://e4n.com/api/x');
    for (const bad of ['http://e4n.com/x', 'https://localhost/x', 'https://127.0.0.1/x', 'https://[::1]/x', 'https://intranet/x', 'https://a.internal/x', 'https://u:p@e4n.com/x', 'ftp://e4n.com', 'bozuk']) {
      assert.throws(() => checkWebhookUrl(bad), /Webhook|Adreste/, bad);
    }
  } finally {
    env.NODE_ENV = old;
  }
});

test('randevu alınınca imzalı olay gider; gizli token ve fazla veri içermez', async () => {
  const [slot] = await listSlots(db, null, type);
  await createBooking(db, null, { type, start: slot.start, guest });
  assert.equal(sent.length, 1);
  const [call] = sent;
  assert.equal(call.url, 'https://e4n.example.test/api/kabumi');
  assert.equal(call.body.event, 'booking.created');
  assert.equal(call.body.company.name, 'Webhookluşirket');
  assert.equal(call.body.booking.status, 'confirmed');
  assert.equal(call.body.booking.guest.email, 'ayse@example.test');
  assert.equal(call.body.booking.guest.phone, '0555');
  assert.equal(call.body.booking.hosts.length, 1);
  assert.equal(new Date(call.body.booking.starts_at).getTime(), slot.start);
  assert.ok(!('token' in call.body.booking) && !call.raw.includes('"token"'));

  const secret = readWebhookSecret((await db.query('SELECT webhook_secret FROM companies WHERE id = $1', [companyId]))[0].webhook_secret);
  assert.equal(call.headers['x-kabumi-signature'], signBody(secret, call.headers['x-kabumi-timestamp'], call.raw));
  assert.notEqual(call.headers['x-kabumi-signature'], signBody('baska-anahtar', call.headers['x-kabumi-timestamp'], call.raw));
  assert.equal(call.headers['x-kabumi-delivery'], call.body.id);
});

test('erteleme ve iptal olayı gider; webhook olmayan şirkette olay yazılmaz', async () => {
  const slots = await listSlots(db, null, type);
  const { token } = await createBooking(db, null, { type, start: slots[2].start, guest });
  const [row] = await db.query('SELECT id FROM bookings WHERE token = $1', [token]);
  await rescheduleBooking(db, null, { bookingId: row.id, type, start: slots[3].start });
  await cancelBooking(db, null, row.id);
  assert.deepEqual(sent.map((s) => s.body.event), ['booking.created', 'booking.rescheduled', 'booking.cancelled']);
  assert.equal(sent[2].body.booking.status, 'cancelled');

  sent = [];
  const [other] = await listSlots(db, null, plain);
  await createBooking(db, null, { type: plain, start: other.start, guest });
  assert.equal(sent.length, 0);
  assert.equal((await db.query('SELECT 1 FROM webhook_events WHERE company_id <> $1', [companyId])).length, 0);
});

test('alıcı kapalıyken olay kaybolmaz: yeniden denenir, çok başarısızsa işaretlenir, elle tekrar denenir', async () => {
  status = 503;
  const slots = await listSlots(db, null, type);
  await createBooking(db, null, { type, start: slots[5].start, guest });
  const [event] = await db.query('SELECT id, attempts, delivered_at FROM webhook_events ORDER BY id DESC LIMIT 1');
  assert.deepEqual([event.attempts, event.delivered_at], [1, null]);
  assert.equal(await deliverWebhooks(db, fake, Date.now()), 0, 'bekleme süresi dolmadan tekrar denenmez');

  let now = Date.now();
  for (let i = 0; i < 5; i++) {
    now += 7 * 3_600_000;
    await deliverWebhooks(db, fake, now);
  }
  const [failed] = await db.query('SELECT attempts, failed_at, last_error FROM webhook_events WHERE id = $1', [event.id]);
  assert.equal(failed.attempts, 6);
  assert.ok(failed.failed_at);
  assert.match(failed.last_error, /503/);
  sent = [];
  assert.equal(await deliverWebhooks(db, fake, now + 7 * 3_600_000), 0, 'başarısız olay kendiliğinden gitmez');

  status = 200;
  await retryWebhook(db, companyId, event.id);
  assert.equal(await deliverWebhooks(db, fake, now + 8 * 3_600_000), 1);
  assert.equal(sent.length, 1);
  const [again] = await recentWebhooks(db, companyId);
  assert.ok(again.delivered_at && !again.failed_at);
});

test('test gönderimi hata verirse nedenini söyler; adres kapatılınca olay yazılmaz', async () => {
  await sendPing(db, companyId);
  assert.equal(sent[0].body.event, 'ping');
  status = 500;
  await assert.rejects(sendPing(db, companyId), /500/);

  await saveWebhook(db, companyId, '');
  const [slot] = await listSlots(db, null, type);
  sent = [];
  await createBooking(db, null, { type, start: slot.start, guest });
  assert.equal(sent.length, 0);
});
