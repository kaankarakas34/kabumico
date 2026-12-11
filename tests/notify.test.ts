import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookingMail } from '../src/lib/notify.ts';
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
