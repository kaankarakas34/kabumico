import { DateTime } from 'luxon';

export type Interval = { start: number; end: number }; // epoch ms, [start, end)
export type Rule = { weekday: number; start_min: number; end_min: number };

export type HostSchedule = {
  userId: number;
  timezone: string;
  rules: Rule[];
  daysOff: string[]; // yyyy-MM-dd, kişinin saat diliminde
  busy: Interval[];
};

export type SlotOptions = {
  now: number;
  durationMin: number;
  bufferMin: number;
  stepMin?: number; // başlangıç saatleri arası; verilmezse süre kadar
  minNoticeMin: number;
  maxDays: number;
  mode: 'single' | 'round_robin' | 'collective';
};

export type Slot = { start: number; hostIds: number[] };

const MIN = 60_000;

function atMinute(day: DateTime, minute: number): number {
  // Yaz saati geçişlerinde duvar saatini korumak için süre eklemek yerine saat atanır.
  const base = minute === 1440 ? day.plus({ days: 1 }) : day;
  return base.set({ hour: Math.floor(minute / 60) % 24, minute: minute % 60 }).toMillis();
}

/** Bir kişinin boş başlangıç saatleri. Izgara, çalışma aralığının başından adım kadar ilerler. */
export function hostSlots(host: HostSchedule, o: SlotOptions): number[] {
  const earliest = o.now + o.minNoticeMin * MIN;
  const latest = o.now + o.maxDays * 24 * 60 * MIN;
  const length = o.durationMin * MIN;
  const step = (o.stepMin ?? o.durationMin) * MIN;
  const buffer = o.bufferMin * MIN;
  const starts = new Set<number>();
  let day = DateTime.fromMillis(o.now, { zone: host.timezone }).startOf('day');

  for (let i = 0; i <= o.maxDays + 1; i++, day = day.plus({ days: 1 })) {
    if (host.daysOff.includes(day.toISODate()!)) continue;
    for (const rule of host.rules) {
      if (rule.weekday !== day.weekday) continue;
      const open = atMinute(day, rule.start_min);
      const close = atMinute(day, rule.end_min);
      for (let start = open; start + length <= close; start += step) {
        if (start < earliest || start > latest) continue;
        const end = start + length;
        const clash = host.busy.some((b) => start < b.end + buffer && end + buffer > b.start);
        if (!clash) starts.add(start);
      }
    }
  }
  return [...starts].sort((a, b) => a - b);
}

export function computeSlots(hosts: HostSchedule[], o: SlotOptions): Slot[] {
  const byStart = new Map<number, number[]>();
  for (const host of hosts) {
    for (const start of hostSlots(host, o)) {
      byStart.set(start, [...(byStart.get(start) ?? []), host.userId]);
    }
  }
  return [...byStart]
    .filter(([, ids]) => o.mode !== 'collective' || ids.length === hosts.length)
    .map(([start, hostIds]) => ({ start, hostIds }))
    .sort((a, b) => a.start - b.start);
}
