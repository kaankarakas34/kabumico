import { test } from 'node:test';
import assert from 'node:assert/strict';
import { busyHalfHours, dayCounts, heatLevel, hourCounts, hourKey, weekStrips } from '../src/lib/heat.ts';

const span = (from: string, to: string) => ({ starts_at: new Date(from), ends_at: new Date(to) });

test('gün ve saat sayımı kullanıcının saat dilimine göre yapılır', () => {
  const bookings = [
    span('2026-12-07T22:00:00Z', '2026-12-07T22:30:00Z'), // İstanbul: 8 Aralık 01:00
    span('2026-12-08T07:30:00Z', '2026-12-08T08:30:00Z'), // 10:30–11:30
    span('2026-12-08T07:00:00Z', '2026-12-08T08:00:00Z'), // 10:00–11:00
  ];
  assert.deepEqual([...dayCounts(bookings, 'Europe/Istanbul')], [['2026-12-08', 3]]);
  const hours = hourCounts(bookings, 'Europe/Istanbul');
  assert.equal(hours.get(hourKey('2026-12-08', 1)), 1);
  assert.equal(hours.get(hourKey('2026-12-08', 10)), 2);
  assert.equal(hours.get(hourKey('2026-12-08', 11)), 1); // 11:00'de biten sayılmaz
  assert.equal(hours.get(hourKey('2026-12-08', 12)), undefined);
});

test('kare tonu 0 ile 4 arasındadır', () => {
  assert.deepEqual([0, 1, 3, 9].map((n) => heatLevel(n, 'hour')), [0, 1, 3, 4]);
  assert.deepEqual([0, 1, 3, 9].map((n) => heatLevel(n, 'day')), [0, 1, 2, 4]);
});

test('dolu yarım saatler kişiye göre ayrılır', () => {
  const rows = [{ user_id: 7, ...span('2026-12-08T07:15:00Z', '2026-12-08T08:15:00Z') }]; // 10:15–11:15
  assert.deepEqual(busyHalfHours(rows, 'Europe/Istanbul'), { 7: ['2026-12-08 10:00', '2026-12-08 10:30', '2026-12-08 11:00'] });
});

test('haftalık çubuklar eskiden yeniye dizilir; aralık dışı sayılmaz', () => {
  const now = Date.parse('2026-12-08T09:00:00Z');
  const at = (date: string) => ({ contact_id: 3, starts_at: new Date(date) });
  const strips = weekStrips([at('2026-12-07T08:00:00Z'), at('2026-12-13T08:00:00Z'), at('2026-11-30T08:00:00Z'), at('2026-12-14T08:00:00Z'), at('2026-01-01T08:00:00Z')], 'Europe/Istanbul', now);
  assert.deepEqual(strips.get(3), [0, 0, 0, 0, 0, 0, 0, 0, 1, 2]);
});
