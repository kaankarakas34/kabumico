import { redirect } from 'next/navigation';
import { appUrl, googleConfigured, OPTIONAL_SCOPES } from '../../lib/google.ts';
import { getDb } from '../../lib/db.ts';
import { BookingError, cancelBooking } from '../../lib/booking.ts';
import { calendarPort, requireUser, withMessage } from '../../lib/server.ts';
import { Lcd } from '../../components/Digits.tsx';
import { Message } from '../../components/Message.tsx';
import { Outcome } from '../../components/Outcome.tsx';
import { SlideNav } from '../../components/SlideNav.tsx';
import { Today } from '../../components/Today.tsx';
import { CalendarCheck, TriangleAlert, Video } from 'lucide-react';
import { CopyButton } from '../../components/client.tsx';
import { Badge, Button, button, Card, Empty, PageTitle, SectionTitle } from '../../components/ui.tsx';

export const dynamic = 'force-dynamic';

const VIEWS = {
  yaklasan: { label: 'Yaklaşan', where: `b.status = 'confirmed' AND b.ends_at > now()`, order: 'ASC' },
  gecmis: { label: 'Geçmiş', where: `b.status = 'confirmed' AND b.ends_at <= now()`, order: 'DESC' },
  iptal: { label: 'İptal', where: `b.status = 'cancelled'`, order: 'DESC' },
} as const;

async function cancel(form: FormData) {
  'use server';
  const user = await requireUser();
  const db = await getDb();
  const id = Number(form.get('id'));
  const [own] = await db.query('SELECT 1 FROM booking_hosts WHERE booking_id = $1 AND user_id = $2', [id, user.id]);
  if (!own) redirect('/panel');
  let target = withMessage('/panel', 'tamam', 'Randevu iptal edildi.');
  try {
    await cancelBooking(db, await calendarPort(), id);
  } catch (error) {
    if (!(error instanceof BookingError)) throw error;
    target = withMessage('/panel', 'hata', error.message);
  }
  redirect(target);
}

export default async function Dashboard({
  searchParams,
}: {
  searchParams: Promise<{ liste?: string; hata?: string; tamam?: string }>;
}) {
  const user = await requireUser();
  const db = await getDb();
  const query = await searchParams;
  const key = query.liste === 'gecmis' || query.liste === 'iptal' ? query.liste : 'yaklasan';
  const view = VIEWS[key];

  const bookings = await db.query(
    `SELECT b.*, t.name AS type_name, c.name AS company_name FROM bookings b
       JOIN booking_hosts h ON h.booking_id = b.id AND h.user_id = $1
       JOIN event_types t ON t.id = b.event_type_id
       JOIN companies c ON c.id = b.company_id
      WHERE ${view.where} ORDER BY b.starts_at ${view.order} LIMIT 100`,
    [user.id],
  );
  const links = await db.query(
    `SELECT t.name, t.slug, t.mode, c.slug AS company_slug, c.name AS company_name
       FROM event_type_hosts h
       JOIN event_types t ON t.id = h.event_type_id AND t.active
       JOIN companies c ON c.id = t.company_id AND c.active
      WHERE h.user_id = $1 ORDER BY c.name, t.duration_min`,
    [user.id],
  );
  const [connection] = await db.query('SELECT google_email, broken, scopes FROM calendar_connections WHERE user_id = $1', [user.id]);

  const missingScopes = connection && OPTIONAL_SCOPES.some((scope) => !connection.scopes.includes(scope));

  const part = (date: Date, options: Intl.DateTimeFormatOptions) =>
    date.toLocaleString('tr-TR', { ...options, timeZone: user.timezone });

  return (
    <>
      <Message hata={query.hata} tamam={query.tamam} />
      <PageTitle title="Bugün">Merhaba {user.name}.</PageTitle>

      <Today user={user} />

      {!googleConfigured() ? (
        <p className="mb-6 flex items-center gap-3 rounded-xl border border-dashed border-line-strong px-4 py-3 text-sm text-ink-2">
          <TriangleAlert className="size-4 shrink-0" /> Google Takvim henüz ayarlanmadı; davet e-postası gönderilmiyor.
        </p>
      ) : connection && !connection.broken ? (
        <div className="mb-6 flex flex-wrap items-center gap-3 text-sm text-ink-2">
          <CalendarCheck className="size-4" /> Google Takvim bağlı: <strong>{connection.google_email}</strong>
          {missingScopes && (
            <p className="flex w-full flex-wrap items-center gap-3 rounded-xl border border-dashed border-line-strong px-4 py-3">
              <span className="flex-1">Hatırlatma e-postaları ve diğer takvimleriniz için yeni izin gerekiyor.</span>
              <a className={button({ variant: 'outline', size: 'sm' })} href="/api/google/start?amac=calendar">İzinleri güncelle</a>
            </p>
          )}
        </div>
      ) : (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-lcd p-5 text-on-screen">
          <div>
            <p className="font-semibold">{connection ? 'Google bağlantısı koptu' : 'Google Takvim bağlı değil'}</p>
            <p className="text-sm text-on-screen/75">Bağlanana kadar saatleriniz randevuya kapalıdır.</p>
          </div>
          <a className={button({ variant: 'outline' })} href="/api/google/start?amac=calendar">Takvimi bağla</a>
        </div>
      )}

      <SectionTitle>Randevularım</SectionTitle>
      <SlideNav
        label="Randevu listesi"
        active={Object.keys(VIEWS).indexOf(key)}
        items={Object.entries(VIEWS).map(([id, v]) => ({ href: `/panel?liste=${id}`, text: v.label }))}
      />

      {bookings.length ? (
        <Card className="divide-y divide-line">
          {bookings.map((b) => {
            const date = new Date(b.starts_at);
            return (
              <article className="flex flex-wrap items-center gap-4 p-4 sm:p-5" key={b.id}>
                <div className="w-14 shrink-0 text-center">
                  <p className="text-2xl font-semibold leading-none tracking-[-0.03em] tabular-nums">{part(date, { day: 'numeric' })}</p>
                  <p className="mt-1 text-[11px] font-semibold uppercase text-ink-3">{part(date, { month: 'short' })}</p>
                </div>
                <Lcd value={part(date, { hour: '2-digit', minute: '2-digit' })} className="px-3 py-2" digits="h-4" />
                <div className="min-w-0 flex-1 basis-48">
                  <p className="font-semibold">{b.guest_name}</p>
                  <p className="truncate text-sm text-ink-2">
                    <a className="hover:underline" href={`mailto:${b.guest_email}`}>{b.guest_email}</a>
                  </p>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-3">
                    <Badge>{b.company_name}</Badge> {b.type_name}
                    {googleConfigured() && !b.google_event_id && key === 'yaklasan' && <Badge solid>Davet gönderilemedi</Badge>}
                  </p>
                  {b.guest_note && <p className="mt-2 text-sm text-ink-2">“{b.guest_note}”</p>}
                  {key === 'gecmis' && <Outcome id={b.id} attendance={b.attendance} note={b.outcome_note} back="/panel?liste=gecmis" />}
                </div>
                {key === 'yaklasan' && (
                  <form action={cancel} className="flex gap-2">
                    {b.meet_url && <a className={button({ variant: 'outline', size: 'sm' })} href={b.meet_url}><Video /> Meet</a>}
                    <input type="hidden" name="id" value={b.id} />
                    <Button variant="ghost" size="sm">İptal et</Button>
                  </form>
                )}
              </article>
            );
          })}
        </Card>
      ) : (
        <Empty title="Burada randevu yok">Aşağıdaki linklerinizden birini paylaşın.</Empty>
      )}

      <SectionTitle count={links.length}>Randevu linklerim</SectionTitle>
      {[...new Map(links.filter((l) => l.mode !== 'collective').map((l) => [l.company_slug, l.company_name])).entries()].map(
        ([companySlug, companyName]) => (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-lcd p-5 text-on-screen" key={companySlug}>
            <div className="min-w-0">
              <p className="font-semibold">{companyName} · tek takvim linki</p>
              <p className="truncate font-mono text-xs text-on-screen/70">/{companySlug}/{user.slug}</p>
            </div>
            <span className="text-ink"><CopyButton value={`${appUrl()}/${companySlug}/${user.slug}`} /></span>
          </div>
        ),
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {links.map((l) => {
          const path = l.mode !== 'collective' ? `/${l.company_slug}/${user.slug}/${l.slug}` : `/${l.company_slug}/${l.slug}`;
          return (
            <Card className="min-w-0 p-5" key={path}>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-3">{l.company_name}</p>
              <p className="mt-1 font-semibold">{l.name}</p>
              <a className="mt-1 mb-4 block truncate font-mono text-xs text-ink-3 hover:text-ink" href={path} target="_blank">{path}</a>
              <CopyButton value={`${appUrl()}${path}`} />
            </Card>
          );
        })}
      </div>
      {!links.length && <Empty title="Henüz bir görüşme türüne eklenmediniz" />}
    </>
  );
}
