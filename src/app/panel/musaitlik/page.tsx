import { redirect } from 'next/navigation';
import { getDb } from '../../../lib/db.ts';
import { requireUser, withMessage } from '../../../lib/server.ts';
import { Message } from '../../../components/Message.tsx';
import { X } from 'lucide-react';
import { Button, button, Card, cn, control, Field, PageTitle, SectionTitle } from '../../../components/ui.tsx';

export const dynamic = 'force-dynamic';

const DAYS = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
const PATH = '/panel/musaitlik';

const toTime = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const toMin = (value: string) => {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

async function save(form: FormData) {
  'use server';
  const user = await requireUser();
  const timezone = String(form.get('timezone'));
  if (!Intl.supportedValuesOf('timeZone').includes(timezone)) redirect(withMessage(PATH, 'hata', 'Saat dilimi geçersiz.'));

  const rules: [number, number, number][] = [];
  for (let day = 1; day <= 7; day++) {
    for (const part of [1, 2]) {
      const from = String(form.get(`from-${day}-${part}`) ?? '');
      const to = String(form.get(`to-${day}-${part}`) ?? '');
      if (!from && !to) continue;
      const start = toMin(from);
      const end = toMin(to);
      if (start === null || end === null || end <= start) {
        redirect(withMessage(PATH, 'hata', `${DAYS[day - 1]}: bitiş saati başlangıçtan sonra olmalı.`));
      }
      rules.push([day, start, end]);
    }
  }
  const db = await getDb();
  await db.tx(async (query) => {
    await query('UPDATE users SET timezone = $1 WHERE id = $2', [timezone, user.id]);
    await query('DELETE FROM availability_rules WHERE user_id = $1', [user.id]);
    for (const rule of rules) {
      await query('INSERT INTO availability_rules (user_id, weekday, start_min, end_min) VALUES ($1,$2,$3,$4)', [
        user.id,
        ...rule,
      ]);
    }
  });
  redirect(withMessage(PATH, 'tamam', 'Kaydedildi.'));
}

async function addDayOff(form: FormData) {
  'use server';
  const user = await requireUser();
  const day = String(form.get('day'));
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    await (await getDb()).query('INSERT INTO days_off (user_id, day) VALUES ($1,$2) ON CONFLICT DO NOTHING', [user.id, day]);
  }
  redirect(PATH);
}

async function removeDayOff(form: FormData) {
  'use server';
  const user = await requireUser();
  await (await getDb()).query('DELETE FROM days_off WHERE user_id = $1 AND day = $2', [user.id, String(form.get('day'))]);
  redirect(PATH);
}

export default async function AvailabilityPage({ searchParams }: { searchParams: Promise<{ hata?: string; tamam?: string }> }) {
  const user = await requireUser();
  const db = await getDb();
  const { hata, tamam } = await searchParams;
  const rules = await db.query('SELECT * FROM availability_rules WHERE user_id = $1 ORDER BY weekday, start_min', [user.id]);
  const off = await db.query('SELECT day FROM days_off WHERE user_id = $1 AND day >= $2 ORDER BY day', [
    user.id,
    new Date().toISOString().slice(0, 10),
  ]);

  const timeInput = cn(control, 'mt-0 h-10 w-[7.5rem] border-lcd bg-lcd font-mono text-sm font-bold tracking-wider text-signal tabular-nums hover:border-signal/60 focus:border-signal focus:bg-lcd');

  return (
    <>
      <Message hata={hata} tamam={tamam} />
      <PageTitle title="Çalışma saatlerim">Tüm şirketleriniz için ortaktır. Kapalı günü boş bırakın.</PageTitle>
      <form action={save}>
        <Card className="divide-y divide-line">
          {DAYS.map((name, i) => {
            const day = i + 1;
            const own = rules.filter((r) => r.weekday === day);
            return (
              <div role="group" aria-label={name} className="flex flex-wrap items-center gap-x-8 gap-y-2 px-5 py-3.5" key={name}>
                <span className={cn('w-24 text-sm font-semibold', !own.length && 'text-ink-3')}>{name}</span>
                {[1, 2].map((n) => (
                  <span className="flex items-center gap-2" key={n}>
                    <input className={timeInput} type="time" name={`from-${day}-${n}`} aria-label={`${name} ${n}. aralık başlangıç`} defaultValue={own[n - 1] ? toTime(own[n - 1].start_min) : ''} />
                    <span className="text-ink-3">–</span>
                    <input className={timeInput} type="time" name={`to-${day}-${n}`} aria-label={`${name} ${n}. aralık bitiş`} defaultValue={own[n - 1] ? toTime(own[n - 1].end_min) : ''} />
                  </span>
                ))}
              </div>
            );
          })}
        </Card>
        <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
          <Field label="Saat dilimi" className="w-64">
            <select className={control} name="timezone" defaultValue={user.timezone}>
              {Intl.supportedValuesOf('timeZone').map((zone) => (
                <option key={zone}>{zone}</option>
              ))}
            </select>
          </Field>
          <Button size="lg">Kaydet</Button>
        </div>
      </form>

      <SectionTitle count={off.length}>İzin günleri</SectionTitle>
      <Card className="p-5">
        <form action={addDayOff} className="flex flex-wrap items-end gap-3">
          <Field label="Tarih"><input className={control} type="date" name="day" required /></Field>
          <Button variant="outline" className="h-11">İzin ekle</Button>
        </form>
        {off.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {off.map((o) => (
              <form action={removeDayOff} key={o.day} className="flex items-center gap-1 rounded-full bg-wash py-1 pr-1 pl-3">
                <span className="font-mono text-sm">{new Date(`${o.day}T00:00:00Z`).toLocaleDateString('tr-TR', { dateStyle: 'medium', timeZone: 'UTC' })}</span>
                <input type="hidden" name="day" value={o.day} />
                <button className={cn(button({ variant: 'ghost' }), 'size-7 rounded-full p-0')} aria-label={`${o.day} iznini kaldır`}><X /></button>
              </form>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}
