'use client';

// Yeni randevuda görüşme seçimi ve saat ızgarası: gün satır, yarım saat sütun. Kareye tıklayınca saat seçilir.
// Anahtarlar kullanıcının saat dilimindeki "YYYY-MM-DD HH:mm" metinleridir; saat dilimi hesabı sunucuda yapılır.
import { useState } from 'react';
import { SidePusher } from './Metal.tsx';
import { cn, control, Field } from './ui.tsx';

export type GridChoice = { value: string; label: string; duration: number; hosts: number[] };

// 07:00–20:30 arası yarım saatler.
const TIMES = Array.from({ length: 28 }, (_, i) => `${String(7 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

const shift = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const text = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('tr-TR', { ...options, timeZone: 'UTC' });

export function SlotGridField({
  choices,
  busy,
  now,
  monday,
  zone,
}: {
  choices: GridChoice[];
  /** Kişi → dolu yarım saatler. */
  busy: Record<number, string[]>;
  now: string;
  monday: string;
  zone: string;
}) {
  const [value, setValue] = useState('');
  const [week, setWeek] = useState(monday);
  const [picked, setPicked] = useState<{ date: string; index: number } | null>(null);

  const choice = choices.find((c) => c.value === value);
  const length = Math.max(1, Math.ceil((choice?.duration ?? 30) / 30));
  const taken = new Set(choice?.hosts.flatMap((id) => busy[id] ?? []));
  const days = Array.from({ length: 7 }, (_, i) => shift(week, i));
  const isTaken = (date: string, index: number) => TIMES.slice(index, index + length).some((time) => taken.has(`${date} ${time}`));
  const end = picked ? TIMES[picked.index + length] ?? '21:00' : '';
  const range = `${text(days[0]!, { day: 'numeric', month: 'short' })} – ${text(days[6]!, { day: 'numeric', month: 'short' })}`;

  return (
    <>
      <Field label="Görüşme ve kişi" className="sm:col-span-2">
        <select className={control} name="choice" required value={value} onChange={(e) => setValue(e.target.value)}>
          <option value="" disabled>Seçin</option>
          {choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </Field>

      <fieldset className="min-w-0 sm:col-span-2">
        <legend className="text-[13px] font-medium text-ink-2">Gün ve saat ({zone})</legend>
        <input type="hidden" name="date" value={picked?.date ?? ''} />
        <input type="hidden" name="time" value={picked ? TIMES[picked.index] : ''} />

        <div className="my-2 flex items-center">
          <button type="button" className="metal-side metal-left" aria-label="Önceki hafta" disabled={week <= monday} onClick={() => setWeek(shift(week, -7))}>
            <SidePusher side="left" />
          </button>
          <div className="metal-case rounded-2xl! p-1.5!">
            <p className="min-w-44 rounded-[10px] bg-lcd px-3 py-2 text-center text-sm font-bold tracking-[0.04em] whitespace-nowrap text-signal">
              {range.toLocaleUpperCase('tr')}
            </p>
          </div>
          <button type="button" className="metal-side metal-right" aria-label="Sonraki hafta" onClick={() => setWeek(shift(week, 7))}>
            <SidePusher side="right" />
          </button>
        </div>

        <div className="heat">
          <div className="overflow-x-auto p-1">
            <div className="heat-grid heat-slots" style={{ gridTemplateColumns: `3.25rem repeat(${TIMES.length}, minmax(1rem, 1fr))` }}>
              <span />
              {TIMES.map((time) => <span key={time} className="w-0">{time.endsWith('00') && Number(time.slice(0, 2)) % 2 === 1 ? time.slice(0, 2) : ''}</span>)}
              {days.map((date) => (
                <div key={date} className="contents">
                  <span>{text(date, { weekday: 'short' })} {Number(date.slice(8))}</span>
                  {TIMES.map((time, index) => {
                    const past = `${date} ${time}` <= now;
                    const full = taken.has(`${date} ${time}`);
                    const selected = picked?.date === date && index >= picked.index && index < picked.index + length;
                    const label = `${text(date, { day: 'numeric', month: 'long' })} ${time}${full ? ' · dolu' : past ? ' · geçmiş' : ''}`;
                    return (
                      <button
                        key={time}
                        type="button"
                        className="heat-cell"
                        title={label}
                        aria-label={label}
                        aria-pressed={selected}
                        data-busy={full || undefined}
                        data-past={past || undefined}
                        disabled={past || !choice || isTaken(date, index)}
                        onClick={() => setPicked({ date, index })}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          <p className="heat-legend">
            <span className="heat-cell" /> Boş <span className="heat-cell" data-busy /> Dolu <span className="heat-cell" aria-pressed="true" /> Seçili
          </p>
        </div>

        <p aria-live="polite" className={cn('mt-2 rounded-[10px] bg-lcd px-3 py-2 text-center text-sm font-bold tracking-[0.04em] text-signal')}>
          {!choice
            ? 'Önce görüşme ve kişiyi seçin'
            : picked
              ? `${text(picked.date, { day: 'numeric', month: 'long', weekday: 'long' })} · ${TIMES[picked.index]}–${end}${isTaken(picked.date, picked.index) ? ' · DOLU' : ''}`
              : 'Izgaradan boş bir saate tıklayın'}
        </p>
      </fieldset>
    </>
  );
}
