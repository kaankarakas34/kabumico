import { whatsappConsent } from '../src/lib/privacy.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookingMail, channels, whatsappParams, whatsappTarget } from '../src/lib/notify.ts';
import { toWhatsappNumber, whatsappRequest } from '../src/lib/whatsapp.ts';
import { icsFile, outlookCalendarUrl, yahooCalendarUrl } from '../src/lib/calendarLinks.ts';

const row = {
  token: 'a'.repeat(32),
  starts_at: '2026-12-17T08:30:00.000Z',
  ends_at: '2026-12-17T09:00:00.000Z',
  guest_name: 'Ayşe',
  guest_email: 'ayse@example.test',
  meet_url: 'https://meet.google.com/abc-defg-hij',
  type_name: 'Tanışma görüşmesi',
  company_name: 'E4N',
  timezone: 'Europe/Istanbul',
  host_names: 'Kaan',
};

test('onay e-postasında katılım ve takvime ekleme bağlantıları vardır', () => {
  const mail = bookingMail(row, 'https://kabumi.co', 'confirmed');
  assert.match(mail.subject, /17 Aralık 2026 Perşembe 11:30/);
  assert.equal(mail.fromName, 'E4N');
  assert.ok(!bookingMail(row, 'https://kabumi.co', 'cancelled').text.includes(row.meet_url));
  for (const part of [row.meet_url, 'calendar.google.com/calendar/render', `/randevu/${row.token}/ics`, 'Kaan']) {
    assert.ok(mail.text.includes(part), part);
  }
});

test('takvim dosyası saatleri UTC yazar', () => {
  const file = icsFile({ ...row, title: 'E4N: Tanışma' });
  assert.match(file, /DTSTART:20261217T083000Z/);
  assert.match(file, /DTEND:20261217T090000Z/);
  assert.match(file, /TRIGGER:-P1D/);
  assert.match(file, /TRIGGER:-PT30M/);
  const entry = { ...row, title: 'E4N: Tanışma' };
  assert.match(outlookCalendarUrl(entry), /^https:\/\/outlook\.live\.com\/.*subject=E4N%3A%20Tan/);
  assert.match(yahooCalendarUrl(entry), /st=20261217T083000Z/);
});

test('WhatsApp numarası, şablon alanları ve izin', () => {
  assert.equal(toWhatsappNumber('0532 123 45 67'), '905321234567');
  assert.equal(toWhatsappNumber('+49 151 2345678'), '491512345678');
  assert.equal(toWhatsappNumber('123 45 67'), null);
  assert.equal(whatsappParams({ ...row, guest_name: 'Ayşe www.kotu.example/x' }, 'https://kabumi.co')[0], 'Ayşe');
  const ready = channels.whatsappReady;
  channels.whatsappReady = () => true;
  const guest = { guest_phone: '05321234567', whatsapp_ok_at: new Date() };
  assert.equal(whatsappTarget(guest, 'confirmed'), '905321234567');
  assert.equal(whatsappTarget({ ...guest, whatsapp_ok_at: null }, 'confirmed'), null);
  assert.equal(whatsappTarget(guest, 'cancelled'), null);
  channels.whatsappReady = ready;
});

test('Kapso anahtarı varsa Kapso, yoksa Meta adresi kullanılır', () => {
  process.env.WHATSAPP_PHONE_NUMBER_ID = '42';
  process.env.KAPSO_API_KEY = 'deneme';
  assert.equal(whatsappRequest('905321234567', ['a']).url, 'https://api.kapso.ai/meta/whatsapp/v24.0/42/messages');
  delete process.env.KAPSO_API_KEY;
  assert.equal(whatsappRequest('905321234567', ['a']).url, 'https://graph.facebook.com/v24.0/42/messages');
  delete process.env.WHATSAPP_PHONE_NUMBER_ID;
});

test('WhatsApp rıza metni reklam olmadığını ve silinmeyi söyler', () => {
  const text = whatsappConsent({ name: 'E4N', privacy_text: '', consent_text: '', legal: {} });
  assert.match(text, /Reklam, kampanya veya tanıtım mesajı gönderilmez/);
  assert.match(text, /görüşme bittiğinde veya iptal edildiğinde randevu sisteminden silinir/);
  assert.doesNotMatch(text, /\[/);
});
