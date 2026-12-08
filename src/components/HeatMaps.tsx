// Saat ekranında kare haritalar. Görünüm globals.css içindeki .heat sınıflarındadır.
// Görüşme olan kare, o haftanın listesine götürür.
import Link from 'next/link';
import type { DateTime } from 'luxon';
import { heatLevel, hourKey } from '../lib/heat.ts';

type Props = {
  counts: Map<string, number>;
  today: string;
  /** Bir güne tıklanınca gidilecek adres. */
  href: (date: string) => string;
};

function Cell({ count, per, title, to, today, future }: { count: number; per: 'hour' | 'day'; title: string; to: string; today?: boolean; future?: boolean }) {
  const props = {
    className: 'heat-cell',
    'data-level': heatLevel(count, per),
    'data-today': today || undefined,
    'data-future': future || undefined,
    title: `${title} · ${count ? `${count} görüşme` : 'boş'}`,
  };
  return count ? <Link {...props} href={to} aria-label={props.title} /> : <span {...props} />;
}

function Screen({ children }: { children: React.ReactNode }) {
  return (
    <div className="heat">
      <div className="overflow-x-auto p-1">{children}</div>
      <p className="heat-legend">
        Az {[0, 1, 2, 3, 4].map((level) => <span key={level} className="heat-cell" data-level={level} />)} Çok
      </p>
    </div>
  );
}

/** Gün satır, saat sütun: seçili haftanın dolu ve boş saatleri. */
export function WeekMap({ days, counts, today, href }: Props & { days: DateTime[] }) {
  // 09–17 her zaman görünür; dışarıda görüşme varsa aralık genişler.
  const used = [...counts.keys()].map((key) => Number(key.split(' ')[1]));
  const first = Math.min(9, ...used);
  const hours = Array.from({ length: Math.max(17, ...used) - first + 1 }, (_, i) => first + i);
  return (
    <Screen>
      <div className="heat-grid heat-week" style={{ gridTemplateColumns: `3.5rem repeat(${hours.length}, minmax(1.75rem, 1fr))` }}>
        <span />
        {hours.map((hour) => <span key={hour} className="text-center">{String(hour).padStart(2, '0')}</span>)}
        {days.map((day) => {
          const date = day.toISODate()!;
          return (
            <div key={date} className="contents">
              <span className={date === today ? 'font-bold text-lime' : undefined}>{day.toFormat('ccc d')}</span>
              {hours.map((hour) => (
                <Cell key={hour} per="hour" count={counts.get(hourKey(date, hour)) ?? 0} title={`${day.toFormat('d LLLL')} ${String(hour).padStart(2, '0')}:00`} to={href(date)} />
              ))}
            </div>
          );
        })}
      </div>
    </Screen>
  );
}

/** Hafta sütun, gün satır (yılın tamamı). */
export function YearMap({ year, counts, today, href }: Props & { year: DateTime }) {
  const start = year.startOf('year');
  const end = year.endOf('year');
  const monday = start.startOf('week');
  const weeks = Array.from({ length: Math.ceil(end.diff(monday, 'weeks').weeks) }, (_, i) => monday.plus({ weeks: i }));
  return (
    <Screen>
      <div className="heat-grid heat-year" style={{ gridTemplateColumns: `1.75rem repeat(${weeks.length}, minmax(0.5rem, 1fr))` }}>
        <span />
        {weeks.map((week) => {
          // Ayın ilk gününü içeren sütuna ay adı yazılır.
          const last = week.plus({ days: 6 });
          const named = last.day <= 7 && last.year === start.year ? last.toFormat('LLL') : '';
          return <span key={week.toISODate()} className="w-0 whitespace-nowrap">{named}</span>;
        })}
        {[0, 1, 2, 3, 4, 5, 6].map((d) => (
          <div key={d} className="contents">
            <span>{d % 2 === 0 ? monday.plus({ days: d }).toFormat('ccc') : ''}</span>
            {weeks.map((week) => {
              const day = week.plus({ days: d });
              const date = day.toISODate()!;
              if (day.year !== start.year) return <span key={date} />;
              return <Cell key={date} per="day" count={counts.get(date) ?? 0} title={day.toFormat('d LLLL')} to={href(date)} today={date === today} future={date > today} />;
            })}
          </div>
        ))}
      </div>
    </Screen>
  );
}

/** Ay satır, gün sütun. */
export function MonthMap({ year, counts, today, href }: Props & { year: DateTime }) {
  const start = year.startOf('year');
  return (
    <Screen>
      <div className="heat-grid heat-months" style={{ gridTemplateColumns: '2rem repeat(31, minmax(0.8rem, 1fr))' }}>
        <span />
        {Array.from({ length: 31 }, (_, i) => <span key={i} className="text-center">{i % 5 === 0 ? i + 1 : ''}</span>)}
        {Array.from({ length: 12 }, (_, m) => {
          const month = start.plus({ months: m });
          return (
            <div key={m} className="contents">
              <span>{month.toFormat('LLL')}</span>
              {Array.from({ length: 31 }, (_, i) => {
                if (i >= month.daysInMonth!) return <span key={i} />;
                const day = month.plus({ days: i });
                const date = day.toISODate()!;
                return <Cell key={i} per="day" count={counts.get(date) ?? 0} title={day.toFormat('d LLLL')} to={href(date)} today={date === today} future={date > today} />;
              })}
            </div>
          );
        })}
      </div>
    </Screen>
  );
}
