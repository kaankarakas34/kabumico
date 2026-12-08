import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openMemoryDb, type Db } from '../src/lib/db.ts';
import { addMember, createCompany, saveEventType, type User } from '../src/lib/admin.ts';
import { BookingError, createBooking, listSlots, type EventType } from '../src/lib/booking.ts';
import { addNote, deleteContact, getContact, listContacts, toCsv, updateContact, withdrawConsent } from '../src/lib/crm.ts';
import { guestFromForm, parseQuestions } from '../src/lib/guest.ts';
import { isDraft, LEGAL_FIELDS, renderDoc } from '../src/lib/privacy.ts';

let db: Db;
let admin: User;
let member: User;
let other: User;
let outsider: User;
let type: EventType;

const guest = { name: 'Ayşe', lastName: 'Yılmaz', email: 'AYSE@example.test', phone: '0532 000 00 00', note: '' };

before(async () => {
  db = await openMemoryDb();
  const a = await createCompany(db, 'Birinci');
  const b = await createCompany(db, 'İkinci');
  admin = await addMember(db, a.id, 'yon@example.test', 'Yönetici', 'admin');
  member = await addMember(db, a.id, 'uye@example.test', 'Üye', 'member');
  other = await addMember(db, a.id, 'baska@example.test', 'Başka', 'member');
  outsider = await addMember(db, b.id, 'dis@example.test', 'Dış', 'admin');
  const id = await saveEventType(db, a.id, {
    name: 'Görüşme', description: '', durationMin: 30, bufferMin: 0, minNoticeMin: 0, maxDays: 14,
    mode: 'single', locationKind: 'meet', locationDetail: '', hostIds: [member.id],
  });
  [type] = await db.query<EventType>('SELECT * FROM event_types WHERE id = $1', [id]);
  const [first, second] = await listSlots(db, null, type);
  await createBooking(db, null, { type, start: first.start, guest });
  // Aynı e-posta, farklı bilgi: anonim form mevcut kaydı ezememeli.
  await createBooking(db, null, { type, start: second.start, guest: { ...guest, name: 'Sahte', phone: '111 111 11 11' } });
});
after(() => db.close());

test('aynı e-posta tek kontak olur ve mevcut bilgiler ezilmez', async () => {
  const list = await listContacts(db, admin);
  assert.equal(list.length, 1);
  assert.equal(list[0].first_name, 'Ayşe');
  assert.equal(list[0].phone, '0532 000 00 00');
  assert.equal(list[0].booking_count, 2);
});

test('kontakları yönetici ve görüşen üye görür; diğer üye ve diğer şirket göremez', async () => {
  const [contact] = await listContacts(db, admin);
  assert.equal((await listContacts(db, member)).length, 1);
  assert.equal((await listContacts(db, other)).length, 0);
  assert.equal((await listContacts(db, outsider)).length, 0);
  assert.equal(await getContact(db, outsider, contact.id), null);
  await assert.rejects(addNote(db, outsider, contact.id, 'x'));
  await assert.rejects(
    updateContact(db, other, contact.id, { firstName: 'x', lastName: '', phone: '', organization: '', status: 'yeni' }),
  );
});

test('arama, durum ve not çalışır', async () => {
  const [contact] = await listContacts(db, member, { search: 'yılmaz' });
  await updateContact(db, member, contact.id, { firstName: 'Ayşe', lastName: 'Yılmaz', phone: contact.phone, organization: 'Acme', status: 'takipte' });
  await addNote(db, member, contact.id, 'Teklif gönderilecek');
  assert.equal((await listContacts(db, admin, { status: 'takipte' })).length, 1);
  assert.equal((await listContacts(db, admin, { search: '%' })).length, 0);
  assert.equal((await getContact(db, admin, contact.id))!.notes[0].body, 'Teklif gönderilecek');
});

test('okuma onayı randevuya zamanıyla yazılır', async () => {
  const [, , third] = await listSlots(db, null, type);
  await createBooking(db, null, { type, start: third.start, guest: { ...guest, email: 'onay@example.test', privacyAck: true, marketingConsent: true } });
  const [contact] = await listContacts(db, admin, { search: 'onay@' });
  const found = (await getContact(db, admin, contact.id))!;
  assert.ok(found.bookings[0].privacy_ack_at);
  assert.match(found.bookings[0].consent_text, /Birinci Açık Rıza Metni/);
  assert.equal(found.contact.consent, true);
  assert.equal((await listContacts(db, admin, { search: 'ayse@' }))[0].consent, false);
  await assert.rejects(withdrawConsent(db, outsider, contact.id));
  await withdrawConsent(db, admin, contact.id);
  assert.equal((await getContact(db, admin, contact.id))!.contact.consent, false);
  await db.query(`UPDATE bookings SET status = 'cancelled' WHERE contact_id = $1`, [contact.id]);
  await db.query('DELETE FROM booking_hosts WHERE booking_id IN (SELECT id FROM bookings WHERE contact_id = $1)', [contact.id]);
  await deleteContact(db, admin, contact.id);
});

test('tarih filtresi randevu gününe göre süzer (Türkiye saati, uçlar dahil)', async () => {
  const [contact] = await listContacts(db, admin);
  const days = (await getContact(db, admin, contact.id))!.bookings
    .map((b) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date(b.starts_at)))
    .sort();
  const count = async (from?: string, to?: string) => (await listContacts(db, admin, { from, to })).length;
  assert.equal(await count(days[0], days.at(-1)), 1);
  assert.equal(await count(days.at(-1)), 1);
  assert.equal(await count(undefined, days[0]), 1);
  assert.equal(await count('2099-01-01'), 0);
  assert.equal(await count(undefined, '2000-01-01'), 0);
  assert.equal(await count('2026-02-31'), 1); // geçersiz tarih yok sayılır
});

test('KVKK metinleri şirket bilgileriyle dolar; eksik alan taslak sayılır', () => {
  const company = { name: 'Marka', privacy_text: '', consent_text: '', legal: {} };
  assert.equal(isDraft(renderDoc('aydinlatma', company)), true);
  const legal = Object.fromEntries(LEGAL_FIELDS.map((f) => [f.key, `değer-${f.key}`]));
  for (const kind of ['aydinlatma', 'acik-riza'] as const) {
    const text = renderDoc(kind, { ...company, legal });
    assert.equal(isDraft(text), false);
    assert.match(text, /değer-unvan/);
  }
});

test('CSV formül enjeksiyonunu etkisizleştirir', async () => {
  const [contact] = await listContacts(db, admin);
  assert.match(toCsv([{ ...contact, organization: '=HYPERLINK("x")' }]), /"'=HYPERLINK\(""x""\)"/);
});

test('silme yalnızca yöneticiye açık ve yaklaşan randevu varken engelli', async () => {
  const [contact] = await listContacts(db, admin);
  await assert.rejects(deleteContact(db, member, contact.id), /yöneticisinde/);
  await assert.rejects(deleteContact(db, admin, contact.id), /yaklaşan/);
  await db.query(`UPDATE bookings SET status = 'cancelled' WHERE contact_id = $1`, [contact.id]);
  await deleteContact(db, admin, contact.id);
  assert.equal((await listContacts(db, admin)).length, 0);
  assert.equal((await db.query(`SELECT 1 FROM bookings WHERE guest_email <> ''`)).length, 0);
});

test('form zorunlu alanları sunucuda denetler', () => {
  const questions = parseQuestions('Bizi nereden duydunuz? *\n\nSektör');
  assert.deepEqual(questions, [
    { label: 'Bizi nereden duydunuz?', required: true },
    { label: 'Sektör', required: false },
  ]);
  const form = new FormData();
  for (const [key, value] of Object.entries({ name: 'A', lastName: 'B', email: 'a@b.test', phone: '0532 000 00 00' })) {
    form.set(key, value);
  }
  form.set('q0', 'Arkadaş');
  assert.throws(() => guestFromForm(form, questions), /aydınlatma/);
  form.set('kvkk', 'on');
  assert.equal(guestFromForm(form, questions).privacyAck, true);
  form.set('q0', '');
  assert.throws(() => guestFromForm(form, questions), BookingError);
  form.set('q0', 'Arkadaş');
  assert.deepEqual(guestFromForm(form, questions).answers, [{ question: 'Bizi nereden duydunuz?', answer: 'Arkadaş' }]);
  form.set('phone', 'yok');
  assert.throws(() => guestFromForm(form, questions), /Telefon/);
});
