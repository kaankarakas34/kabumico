// /sirket/toplanti  veya  /sirket/kisi/toplanti
import { notFound, redirect } from 'next/navigation';
import { Clock, MapPin, Phone, Users, Video } from 'lucide-react';
import { getDb } from '../../../lib/db.ts';
import { BookingError, createBooking, effectiveMode, hostsOf, listSlots, type EventType } from '../../../lib/booking.ts';
import { calendarPort, rateLimited, withMessage } from '../../../lib/server.ts';
import { SlotPicker } from '../../../components/SlotPicker.tsx';
import { Message } from '../../../components/Message.tsx';
import { guestFromForm, type Question } from '../../../lib/guest.ts';
import { whatsappConfigured } from '../../../lib/whatsapp.ts';
import { PersonPicker } from '../../../components/PersonPicker.tsx';
import { CombinedBooking } from '../../../components/CombinedBooking.tsx';

export const dynamic = 'force-dynamic';

async function resolve(companySlug: string, path: string[]) {
  if (path.length < 1 || path.length > 2) return null;
  const db = await getDb();
  const typeSlug = path[path.length - 1];
  const [row] = await db.query(
    `SELECT t.*, c.name AS company_name, c.assignment, c.questions FROM event_types t JOIN companies c ON c.id = t.company_id
      WHERE c.slug = $1 AND c.active AND t.slug = $2 AND t.active`,
    [companySlug, typeSlug],
  );
  if (!row) return null;
  const type = row as EventType & { company_name: string; assignment: 'auto' | 'choose'; questions: Question[] };
  const hosts = await hostsOf(db.query, type);
  let person: (typeof hosts)[number] | undefined;
  let choosing = false;
  if (path.length === 2) {
    // Kişisel link: şirket ayarı ne olursa olsun o kişiyle.
    person = hosts.find((h) => h.slug === path[0]);
    if (!person || type.mode === 'collective') return null;
    type.mode = 'single';
  } else {
    type.mode = effectiveMode(type.mode, type.assignment);
    if (type.mode === 'single') {
      choosing = hosts.length > 1;
      person = hosts[0];
    }
  }
  return { db, type, hosts, person, choosing };
}

const LOCATION = { meet: 'Google Meet', phone: 'Telefon', address: 'Yüz yüze' } as const;

export default async function BookingPage(props: {
  params: Promise<{ company: string; path: string[] }>;
  searchParams: Promise<{ hata?: string }>;
}) {
  const { company, path } = await props.params;
  const { hata } = await props.searchParams;
  const found = await resolve(company, path);
  if (!found) {
    // /sirket/kisi: kişinin tüm süreleri tek takvimde.
    if (path.length === 1) return <CombinedBooking companySlug={company} personSlug={path[0]} error={hata} />;
    notFound();
  }
  const { db, type, hosts, person, choosing } = found;
  if (choosing) {
    return (
      <PersonPicker
        company={type.company_name}
        title={type.name}
        people={hosts.map((h) => ({ name: h.name, href: `/${company}/${h.slug}/${type.slug}` }))}
      />
    );
  }
  const slots = await listSlots(db, await calendarPort(), type, { personId: person?.id });
  const here = `/${company}/${path.join('/')}`;

  async function book(form: FormData) {
    'use server';
    const fresh = await resolve(company, path);
    if (!fresh || fresh.choosing) notFound();
    // Gizli alanı yalnızca botlar doldurur.
    if (form.get('website')) redirect(here);
    if (await rateLimited('rezervasyon')) redirect(withMessage(here, 'hata', 'Çok fazla deneme. Biraz sonra tekrar deneyin.'));
    let target: string;
    try {
      const result = await createBooking(fresh.db, await calendarPort(), {
        type: fresh.type,
        personId: fresh.person?.id,
        start: Number(form.get('start')),
        guest: guestFromForm(form, fresh.type.questions),
      });
      target = `/randevu/${result.token}?yeni=1${result.syncFailed ? '&davet=0' : ''}${result.sent.mail ? '&posta=1' : ''}${result.sent.whatsapp ? '&wa=1' : ''}`;
    } catch (error) {
      if (!(error instanceof BookingError)) throw error;
      target = withMessage(here, 'hata', error.message);
    }
    redirect(target);
  }

  const who = type.mode === 'single' ? person?.name : type.mode === 'collective' ? hosts.map((h) => h.name).join(', ') : null;
  const Place = type.location_kind === 'meet' ? Video : type.location_kind === 'phone' ? Phone : MapPin;

  return (
    <main className="mx-auto flex min-h-svh max-w-4xl flex-col justify-center px-4 py-12">
      <SlotPicker
        choices={[{ id: type.id, name: type.name, duration: type.duration_min, detail: '', slots: slots.map((s) => s.start) }]}
        action={book}
        askGuest
        questions={type.questions}
        privacyHref={`/${(await props.params).company}/aydinlatma`}
        consentHref={`/${(await props.params).company}/acik-riza`}
        whatsappHref={whatsappConfigured() ? `/${(await props.params).company}/whatsapp-riza` : undefined}
        submitLabel="Randevuyu onayla"
        notice={<Message hata={hata} />}
        ticket={
          <>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-on-screen/75">{type.company_name}</p>
            <h1 className="mt-3 text-[26px] font-semibold leading-tight tracking-[-0.03em]">{type.name}</h1>
            {type.description && <p className="mt-3 text-sm text-on-screen/70">{type.description}</p>}
            <ul className="mt-6 space-y-3 text-sm text-on-screen/80 [&_li]:flex [&_li]:items-center [&_li]:gap-3 [&_svg]:size-4 [&_svg]:shrink-0">
              <li><Clock /> {type.duration_min} dakika</li>
              <li><Place /> {LOCATION[type.location_kind]}</li>
              {who && <li><Users /> {who}</li>}
            </ul>
          </>
        }
      />
    </main>
  );
}
