// Ziyaretçinin gizli linki: görüntüle, ertele, iptal et.
import { notFound, redirect } from 'next/navigation';
import { CalendarClock, Check, Video, X } from 'lucide-react';
import { Button, button, Card } from '../../../components/ui.tsx';
import { Booked } from '../../../components/client.tsx';
import { googleCalendarUrl, outlookCalendarUrl, yahooCalendarUrl } from '../../../lib/calendarLinks.ts';
import { getDb } from '../../../lib/db.ts';
import { BookingError, cancelBooking, effectiveMode, listSlots, rescheduleBooking, type EventType } from '../../../lib/booking.ts';
import { calendarPort, rateLimited, withMessage } from '../../../lib/server.ts';
import { SlotPicker } from '../../../components/SlotPicker.tsx';
import { Lcd } from '../../../components/Digits.tsx';
import { Message } from '../../../components/Message.tsx';

export const dynamic = 'force-dynamic';

async function load(token: string) {
  const db = await getDb();
  const [booking] = await db.query(
    `SELECT b.*, c.name AS company_name, c.timezone, c.assignment FROM bookings b JOIN companies c ON c.id = b.company_id
      WHERE b.token = $1`,
    [token],
  );
  if (!booking) return null;
  const [type] = await db.query<EventType>('SELECT * FROM event_types WHERE id = $1', [booking.event_type_id]);
  type.mode = effectiveMode(type.mode, booking.assignment);
  const hosts = await db.query(
    'SELECT u.id, u.name FROM booking_hosts h JOIN users u ON u.id = h.user_id WHERE h.booking_id = $1',
    [booking.id],
  );
  return { db, booking, type, hosts };
}

export default async function ManagePage(props: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ yeni?: string; davet?: string; posta?: string; wa?: string; ertele?: string; hata?: string; tamam?: string }>;
}) {
  const { token } = await props.params;
  const query = await props.searchParams;
  const found = await load(token);
  if (!found) notFound();
  const { db, booking, type, hosts } = found;
  const here = `/randevu/${token}`;
  const upcoming = booking.status === 'confirmed' && new Date(booking.starts_at).getTime() > Date.now();
  const starts = new Date(booking.starts_at);
  const date = starts.toLocaleDateString('tr-TR', { dateStyle: 'full', timeZone: booking.timezone });
  const clock = starts.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: booking.timezone });

  async function cancel() {
    'use server';
    const fresh = await load(token);
    if (!fresh) notFound();
    let target = withMessage(here, 'tamam', 'Randevu iptal edildi.');
    try {
      await cancelBooking(fresh.db, await calendarPort(), fresh.booking.id);
    } catch (error) {
      if (!(error instanceof BookingError)) throw error;
      target = withMessage(here, 'hata', error.message);
    }
    redirect(target);
  }

  async function move(form: FormData) {
    'use server';
    const fresh = await load(token);
    if (!fresh) notFound();
    if (await rateLimited('erteleme')) redirect(withMessage(here, 'hata', 'Çok fazla deneme. Biraz sonra tekrar deneyin.'));
    let target = withMessage(here, 'tamam', 'Randevu yeni saate alındı.');
    try {
      await rescheduleBooking(fresh.db, await calendarPort(), {
        bookingId: fresh.booking.id,
        type: fresh.type,
        start: Number(form.get('start')),
      });
    } catch (error) {
      if (!(error instanceof BookingError)) throw error;
      target = withMessage(`${here}?ertele=1`, 'hata', error.message);
    }
    redirect(target);
  }

  let slots: number[] = [];
  if (upcoming && query.ertele) {
    // Erteleme aynı kişilerle yapılır, bu yüzden hepsinin birden boş olduğu saatler gösterilir.
    const list = await listSlots(db, await calendarPort(), { ...type, mode: hosts.length > 1 ? 'collective' : type.mode }, {
      personId: hosts.length === 1 && type.mode === 'single' ? hosts[0].id : undefined,
      excludeBookingId: booking.id,
    });
    slots = list.filter((s) => hosts.every((h) => s.hostIds.includes(h.id))).map((s) => s.start);
  }

  const title = booking.status === 'cancelled' ? 'Randevu iptal edildi' : query.yeni ? 'Randevunuz alındı' : 'Randevunuz';
  const details = (
    <>
      <p className="font-semibold">{type.name} · {type.duration_min} dakika</p>
      <p className="mt-1 text-sm">{date}</p>
      <span data-theme="dark" className="mt-3 inline-block">
        <Lcd value={clock} className="bg-paper px-4 py-3" digits="h-8" />
      </span>
      <p className="mt-1 text-xs opacity-50">{booking.timezone}</p>
    </>
  );

  if (upcoming && query.ertele) {
    return (
      <main className="mx-auto flex min-h-svh max-w-4xl flex-col justify-center px-4 py-12">
        <SlotPicker
          choices={[{ id: type.id, name: type.name, duration: type.duration_min, detail: '', slots }]}
          action={move}
          askGuest={false}
          submitLabel="Bu saate al"
          notice={
            <>
              <Message hata={query.hata} />
              <a className={`${button({ variant: 'ghost', size: 'sm' })} mb-3`} href={here}>Vazgeç</a>
            </>
          }
          ticket={
            <>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-on-screen/75">{booking.company_name}</p>
              <h1 className="mt-3 mb-6 text-[26px] font-semibold leading-tight tracking-[-0.03em]">Yeni saat seçin</h1>
              <p className="mb-2 text-xs text-on-screen/70">Mevcut randevu</p>
              {details}
            </>
          }
        />
      </main>
    );
  }

  // Katıl düğmesi görüşmeye 15 dakika kala açılır; öncesinde link saatiyle birlikte gösterilir.
  const live = upcoming ? starts.getTime() - Date.now() <= 15 * 60_000 : Date.now() < new Date(booking.ends_at).getTime();
  const joinable = booking.status === 'confirmed' && Boolean(booking.meet_url) && Date.now() < new Date(booking.ends_at).getTime();
  const mailed = query.posta === '1';

  const entry = { ...booking, title: `${booking.company_name}: ${type.name}`, location_detail: type.location_detail };

  const Mark = booking.status === 'cancelled' ? X : upcoming ? Check : CalendarClock;
  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col justify-center px-4 py-12">
      <Message hata={query.hata} tamam={query.tamam} />
      <Card className="overflow-hidden">
        <div className="flex flex-col items-center px-8 pt-10 pb-8 text-center">
          <span className="flex size-14 items-center justify-center rounded-full bg-primary text-on-primary animate-in zoom-in-95 fade-in">
            <Mark className="size-6" />
          </span>
          <h1 className="mt-5 text-2xl font-semibold tracking-[-0.03em]">{title}</h1>
          <p className="mt-1 text-sm text-ink-3">{booking.company_name}</p>
        </div>
        <div className="border-t border-dashed border-line-strong px-8 py-6">
          {details}
          <p className="mt-3 text-sm text-ink-2">{hosts.map((h) => h.name).join(', ')}</p>
          {type.location_kind !== 'meet' && type.location_detail && <p className="mt-1 text-sm">{type.location_detail}</p>}
          {joinable && live && (
            <a className={`${button()} mt-4 w-full`} href={booking.meet_url} target="_blank" rel="noreferrer"><Video /> Google Meet'e katıl</a>
          )}
          {joinable && !live && (
            <p className="mt-4 text-sm">
              {date}, saat {clock}’de bu linkten katılacaksınız:{' '}
              <a className="break-all font-semibold underline" href={booking.meet_url} target="_blank" rel="noreferrer">{booking.meet_url}</a>
            </p>
          )}
          {upcoming && (
            <div className="mt-5">
              <p className="flex items-center gap-2 text-sm font-semibold"><CalendarClock className="size-4" /> Takvime ekle</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {[
                  ['Google', googleCalendarUrl(entry)],
                  ['Apple', `${here}/ics`],
                  ['Outlook', outlookCalendarUrl(entry)],
                  ['Yahoo', yahooCalendarUrl(entry)],
                ].map(([label, href]) => (
                  <a key={label} className={button({ variant: 'outline' })} href={href} target="_blank" rel="noreferrer">{label}</a>
                ))}
              </div>
              <p className="mt-2 text-xs text-ink-3">
                <a className="underline" href={outlookCalendarUrl(entry, 'outlook.office.com')} target="_blank" rel="noreferrer">Outlook iş hesabı</a>
                {' · '}
                <a className="underline" href={`${here}/ics`} target="_blank">Diğer takvimler (.ics dosyası)</a>
              </p>
            </div>
          )}
          {query.yeni && upcoming && mailed && (
            <p className="mt-4 rounded-xl bg-wash p-3 text-sm">
              Randevu bilgileri <strong>{booking.guest_email}</strong> adresine gönderildi{query.wa === '1' ? ' ve WhatsApp’tan iletildi' : ''}.
              E-posta gelmediyse spam (gereksiz) klasörünü kontrol ediniz.
            </p>
          )}
          {query.yeni && upcoming && !mailed && (
            <p className="mt-4 rounded-xl bg-wash p-3 text-sm">
              {query.wa === '1'
                ? 'Randevu bilgileri WhatsApp’tan iletildi. E-posta gönderilemedi.'
                : 'Randevu kaydedildi ancak e-posta gönderilemedi. Bu sayfadaki linki ve takvim düğmelerini kullanın.'}
            </p>
          )}
          {query.yeni && <Booked />}
        </div>
        {upcoming && (
          <form action={cancel} className="grid grid-cols-2 gap-2 border-t border-line p-4">
            <a className={button({ variant: 'outline' })} href={`${here}?ertele=1`}>Ertele</a>
            <Button variant="ghost">İptal et</Button>
          </form>
        )}
      </Card>
      {upcoming && <p className="mt-4 text-center text-xs text-ink-3">Ertelemek veya iptal etmek için bu sayfanın adresini saklayın.</p>}
    </main>
  );
}
