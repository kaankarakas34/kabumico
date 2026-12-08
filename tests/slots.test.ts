import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeSlots, type HostSchedule, type SlotOptions } from '../src/lib/slots.ts';

const at = (iso: string) => Date.parse(iso);
const iso = (ms: number) => new Date(ms).toISOString();

const options: SlotOptions = {
  now: at('2026-12-13T12:00:00Z'), // pazar
  durationMin: 60,
  bufferMin: 0,
  minNoticeMin: 0,
  maxDays: 1,
  mode: 'single',
};

const host = (over: Partial<HostSchedule> = {}): HostSchedule => ({
  userId: 1,
  timezone: 'Europe/Istanbul',
  rules: [{ weekday: 1, start_min: 540, end_min: 720 }], // pazartesi 09–12
  daysOff: [],
  busy: [],
  ...over,
});

const starts = (hosts: HostSchedule[], over: Partial<SlotOptions> = {}) =>
  computeSlots(hosts, { ...options, ...over }).map((s) => iso(s.start));

test('çalışma saatleri kişinin saat diliminden UTC\'ye çevrilir', () => {
  assert.deepEqual(starts([host()]), [
    '2026-12-14T06:00:00.000Z',
    '2026-12-14T07:00:00.000Z',
    '2026-12-14T08:00:00.000Z',
  ]);
});

test('dolu saat ve ara süre komşu saatleri kapatır', () => {
  const busy = [{ start: at('2026-12-14T07:00:00Z'), end: at('2026-12-14T08:00:00Z') }];
  assert.deepEqual(starts([host({ busy })]), ['2026-12-14T06:00:00.000Z', '2026-12-14T08:00:00.000Z']);
  assert.deepEqual(starts([host({ busy })], { bufferMin: 15 }), []);
});

test('izin günü ve en erken rezervasyon süresi uygulanır', () => {
  assert.deepEqual(starts([host({ daysOff: ['2026-12-14'] })]), []);
  assert.deepEqual(starts([host()], { minNoticeMin: 19 * 60 }), [
    '2026-12-14T07:00:00.000Z',
    '2026-12-14T08:00:00.000Z',
  ]);
});

test('yaz saatine geçiş gününde duvar saati korunur', () => {
  const berlin = host({ timezone: 'Europe/Berlin', rules: [{ weekday: 7, start_min: 540, end_min: 600 }] });
  assert.deepEqual(starts([berlin], { now: at('2027-03-27T12:00:00Z') }), ['2027-03-28T07:00:00.000Z']);
});

test('sırayla dağıtım birleşimi, ortak toplantı kesişimi verir', () => {
  const second = host({ userId: 2, rules: [{ weekday: 1, start_min: 600, end_min: 780 }] }); // 10–13
  assert.equal(starts([host(), second], { mode: 'round_robin' }).length, 4);
  assert.deepEqual(starts([host(), second], { mode: 'collective' }), [
    '2026-12-14T07:00:00.000Z',
    '2026-12-14T08:00:00.000Z',
  ]);
});

test('adım süreden kısaysa buçuklu saatler de açılır ama çalışma saati aşılmaz', () => {
  assert.deepEqual(starts([host()], { stepMin: 30 }), [
    '2026-12-14T06:00:00.000Z',
    '2026-12-14T06:30:00.000Z',
    '2026-12-14T07:00:00.000Z',
    '2026-12-14T07:30:00.000Z',
    '2026-12-14T08:00:00.000Z',
  ]);
});
