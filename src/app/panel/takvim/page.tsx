// Ekip takvimi: kimin ne zaman görüşmesi var. Liste veya kare harita (saat, yıl, ay) görünümü.
import { cookies } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Video } from 'lucide-react';
import { Digits } from '../../../components/Digits.tsx';
import { MonthMap, WeekMap, YearMap } from '../../../components/HeatMaps.tsx';
import { Message } from '../../../components/Message.tsx';
import { Knob, SidePusher } from '../../../components/Metal.tsx';
import { RememberView } from '../../../components/RememberView.tsx';
import { SlideNav } from '../../../components/SlideNav.tsx';
import { Badge, button, cn, control, PageTitle } from '../../../components/ui.tsx';
import { BookingError } from '../../../lib/booking.ts';
import { ATTENDANCE } from '../../../lib/crm.ts';
import { getDb } from '../../../lib/db.ts';
import { dayCounts, hourCounts } from '../../../lib/heat.ts';
import { calendarPort, requireUser, withMessage } from '../../../lib/server.ts';
import { cancelTeamBooking, teamFilters, teamWeek, weekStart } from '../../../lib/team.ts';

export const dynamic = 'force-dynamic';

const VIEWS = { liste: 'Liste', saat: 'Hafta × saat', yil: 'Yıl', ay: 'Ay × gün' };
type View = keyof typeof VIEWS;
const VIEW_COOKIE = 'takvim-gorunum';

async function cancel(form: FormData) {
  'use server';
  const user = await requireUser();
  // Aynı hafta ve süzgece dönülür; yalnızca bu sayfanın kendi adresi kabul edilir.
  const back = String(form.get('back') ?? '');
  const page = back.startsWith('/panel/takvim?') ? back : '/panel/takvim';
  let target = withMessage(page, 'tamam', 'Randevu iptal edildi.');
  try {
    await cancelTeamBooking(await getDb(), await calendarPort(), user, Number(form.get('id')));
  } catch (error) {
    if (!(error instanceof BookingError)) throw error;
    target = withMessage(page, 'hata', error.message);
  }
  redirect(target);
}

export default async function TeamCalendar(props: {
  searchParams: Promise<{ gorunum?: string; hafta?: string; sirket?: string; kisi?: string; hata?: string; tamam?: string }>;
}) {
  const query = await props.searchParams;
  const user = await requireUser();
  const db = await getDb();
  const monday = weekStart(query.hafta, user.timezone);
  // Adresteki seçim, yoksa en son kullanılan görünüm.
  const wanted = query.gorunum ?? (await cookies()).get(VIEW_COOKIE)?.value ?? '';
  const view: View = Object.hasOwn(VIEWS, wanted) ? (wanted as View) : 'liste';
  const yearly = view === 'yil' || view === 'ay';
  // Yıl görünümlerinde haftanın perşembesi hangi yıldaysa o yıl gösterilir.
  const period = yearly ? monday.plus({ days: 3 }).startOf('year') : monday;
  const next = period.plus(yearly ? { years: 1 } : { weeks: 1 });
  const companyId = Number(query.sirket) || undefined;
  const personId = Number(query.kisi) || undefined;
  const [{ companies, people }, bookings] = await Promise.all([
    teamFilters(db, user),
    teamWeek(db, user, period.toJSDate(), next.toJSDate(), { companyId, personId }),
  ]);
  const today = new Date().toLocaleDateString('en-CA', { timeZone: user.timezone });
  const dayKey = (value: Date) => new Date(value).toLocaleDateString('en-CA', { timeZone: user.timezone });
  const clock = (value: Date) =>
    new Date(value).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: user.timezone });
  const link = (week: string, as: View = view) =>
    `/panel/takvim?${new URLSearchParams({ gorunum: as, hafta: week, ...(companyId ? { sirket: String(companyId) } : {}), ...(personId ? { kisi: String(personId) } : {}) })}`;
  // Yıl değiştirirken 4 Ocak kullanılır: her zaman o yılın ilk haftasındadır.
  const step = (direction: 1 | -1) =>
    link((yearly ? period.plus({ years: direction }).set({ day: 4 }) : monday.plus({ weeks: direction })).toISODate()!);
  const days = Array.from({ length: 7 }, (_, i) => monday.plus({ days: i }).setLocale('tr'));
  const short = `${days[0]!.toFormat('d LLL')} – ${days[6]!.toFormat('d LLL')}`;
  const range = yearly ? String(period.year) : `${short} ${days[6]!.year}`;
  const map = { today, href: (date: string) => link(date, 'liste') };

  return (
    <>
      <RememberView name={VIEW_COOKIE} value={view} />
      <Message hata={query.hata} tamam={query.tamam} />
      <PageTitle title="Ekip takvimi" action={<Link className={cn(button({ variant: null }), 'bg-primary text-on-primary hover:bg-primary/85 metal-sunken h-11 gap-3 rounded-full pr-[5px] pl-5')} href="/panel/yeni">Yeni randevu <Knob /></Link>}>
        {range} · {bookings.length} görüşme
      </PageTitle>

      <SlideNav
        label="Görünüm"
        active={Object.keys(VIEWS).indexOf(view)}
        items={(Object.keys(VIEWS) as View[]).map((key) => ({ href: link(monday.toISODate()!, key), text: VIEWS[key] }))}
      />

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex items-center">
            <Link className="metal-side metal-left" href={step(-1)} aria-label={yearly ? 'Önceki yıl' : 'Önceki hafta'}>
              <SidePusher side="left" />
            </Link>
            <div className="metal-case rounded-2xl! p-1.5!">
              <p className="min-w-44 rounded-[10px] bg-lcd px-3 py-2 text-center text-sm font-bold tracking-[0.04em] whitespace-nowrap text-signal">
                {(yearly ? range : short).toLocaleUpperCase('tr')}
              </p>
            </div>
            <Link className="metal-side metal-right" href={step(1)} aria-label={yearly ? 'Sonraki yıl' : 'Sonraki hafta'}>
              <SidePusher side="right" />
            </Link>
          </div>
          <Link className={button({ variant: 'outline', size: 'sm' })} href={link(weekStart(undefined, user.timezone).toISODate()!)}>{yearly ? 'Bu yıl' : 'Bu hafta'}</Link>
        </div>
        <form method="get" className="flex flex-wrap gap-2">
          <input type="hidden" name="gorunum" value={view} />
          <input type="hidden" name="hafta" value={monday.toISODate()!} />
          <select className={cn(control, 'mt-0 h-9 w-auto text-sm')} name="sirket" defaultValue={companyId ?? ''} aria-label="Şirket" key={`s${companyId}`}>
            <option value="">Tüm şirketler</option>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select className={cn(control, 'mt-0 h-9 w-auto text-sm')} name="kisi" defaultValue={personId ?? ''} aria-label="Kişi" key={`k${personId}`}>
            <option value="">Herkes</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button className={button({ variant: 'outline', size: 'sm' })}>Süz</button>
        </form>
      </div>

      {view === 'saat' && <WeekMap days={days} counts={hourCounts(bookings, user.timezone)} {...map} />}
      {view === 'yil' && <YearMap year={period.setLocale('tr')} counts={dayCounts(bookings, user.timezone)} {...map} />}
      {view === 'ay' && <MonthMap year={period.setLocale('tr')} counts={dayCounts(bookings, user.timezone)} {...map} />}

      {view === 'liste' && (
        <div data-wide className="grid gap-2 xl:grid-cols-7">
          {days.map((day) => {
            const key = day.toISODate()!;
            const list = bookings.filter((b) => dayKey(b.starts_at) === key);
            return (
              <section key={key} className={cn('min-w-0 rounded-2xl bg-paper p-2 shadow-card', !list.length && 'max-xl:py-1')}>
                <h2 className="flex items-baseline gap-2 px-1 py-1 xl:flex-col xl:items-center xl:gap-0">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-3">{day.toFormat('ccc')}</span>
                  <span className={cn('rounded-md px-1.5 text-lg font-semibold tabular-nums', key === today && 'bg-lime text-on-lime')}>{day.day}</span>
                </h2>
                {list.length > 0 && (
                  <ul className="mt-1 grid gap-1.5 sm:grid-cols-2 xl:grid-cols-1">
                    {list.map((b) => (
                      <li key={b.id} data-theme="dark" className="min-w-0 rounded-xl bg-canvas p-2.5 text-ink">
                        <Digits value={clock(b.starts_at)} className="h-3.5 text-signal" />
                        <p className="mt-1.5 truncate text-sm font-semibold" title={b.guest_name ?? 'Dolu'}>{b.guest_name ?? 'Dolu'}</p>
                        <p className="truncate text-xs text-ink-2" title={b.hosts}>{b.hosts}</p>
                        <p className="truncate text-xs text-ink-3" title={`${b.company_name} · ${b.type_name}`}>{b.company_name}</p>
                        {b.attendance && <p className="mt-1"><Badge>{ATTENDANCE[b.attendance as keyof typeof ATTENDANCE]}</Badge></p>}
                        {b.meet_url && new Date(b.ends_at).getTime() > Date.now() && (
                          <a className="mt-1 inline-flex items-center gap-1 text-xs text-signal hover:underline" href={b.meet_url}><Video className="size-3" /> Meet</a>
                        )}
                        {b.can_cancel && (
                          <details className="mt-1.5 text-xs">
                            <summary className="text-ink-3 hover:text-ink">İptal et</summary>
                            <form action={cancel} className="mt-1.5">
                              <input type="hidden" name="id" value={b.id} />
                              <input type="hidden" name="back" value={link(monday.toISODate()!)} />
                              <p className="text-ink-2">Google daveti gittiyse ziyaretçiye iptal bildirilir.</p>
                              <button className={cn(button({ variant: 'outline', size: 'sm' }), 'mt-1.5')}>Evet, iptal et</button>
                            </form>
                          </details>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
