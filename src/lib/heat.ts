// Takvim kare haritalarının sayımları. Tarihler kullanıcının saat dilimine göre ayrılır.
import { DateTime } from 'luxon';

type Span = { starts_at: Date; ends_at: Date };

/** Gün (YYYY-MM-DD) → o gün başlayan görüşme sayısı. */
export function dayCounts(bookings: Span[], zone: string) {
  const counts = new Map<string, number>();
  for (const booking of bookings) {
    const key = DateTime.fromJSDate(new Date(booking.starts_at), { zone }).toISODate()!;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export const hourKey = (date: string, hour: number) => `${date} ${hour}`;

/** "gün saat" → o saat dilimine değen görüşme sayısı. 10:30–11:30 hem 10 hem 11'de görünür. */
export function hourCounts(bookings: Span[], zone: string) {
  const counts = new Map<string, number>();
  for (const booking of bookings) {
    const end = DateTime.fromJSDate(new Date(booking.ends_at), { zone });
    let hour = DateTime.fromJSDate(new Date(booking.starts_at), { zone }).startOf('hour');
    for (; hour < end; hour = hour.plus({ hours: 1 })) {
      const key = hourKey(hour.toISODate()!, hour.hour);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return counts;
}

/** Kare tonu (0–4). Bir saatte her görüşme bir ton, bir günde her iki görüşme bir ton. */
export const heatLevel = (count: number, per: 'hour' | 'day') => Math.min(4, Math.ceil(count / (per === 'hour' ? 1 : 2)));

/** Kişi → dolu yarım saatler ("YYYY-MM-DD HH:mm", verilen saat diliminde). */
export function busyHalfHours(rows: (Span & { user_id: number })[], zone: string) {
  const busy: Record<number, string[]> = {};
  for (const row of rows) {
    const end = DateTime.fromJSDate(new Date(row.ends_at), { zone });
    const start = DateTime.fromJSDate(new Date(row.starts_at), { zone });
    let slot = start.startOf('minute').minus({ minutes: start.minute % 30 });
    for (; slot < end; slot = slot.plus({ minutes: 30 })) (busy[row.user_id] ??= []).push(slot.toFormat('yyyy-MM-dd HH:mm'));
  }
  return busy;
}

/** Kontak → son `weeks` haftanın haftalık görüşme sayıları; son eleman içinde bulunulan haftadır. */
export function weekStrips(rows: { contact_id: number; starts_at: Date }[], zone: string, now = Date.now(), weeks = 10) {
  const current = DateTime.fromMillis(now, { zone }).startOf('week');
  const strips = new Map<number, number[]>();
  for (const row of rows) {
    const week = DateTime.fromJSDate(new Date(row.starts_at), { zone }).startOf('week');
    const index = weeks - 1 - Math.round(current.diff(week, 'weeks').weeks);
    if (index < 0 || index >= weeks) continue;
    const strip = strips.get(row.contact_id) ?? Array<number>(weeks).fill(0);
    strip[index]! += 1;
    strips.set(row.contact_id, strip);
  }
  return strips;
}

