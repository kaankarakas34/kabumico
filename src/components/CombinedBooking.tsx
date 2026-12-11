// Tek takvim: ziyaretçi önce saati seçer, süre sonra sorulur.
// /sirket  (şirketin tüm görüşmeleri)  veya  /sirket/kisi  (yalnızca o kişininkiler)
import { notFound, redirect } from 'next/navigation';
import { Clock, Users } from 'lucide-react';
import { getDb, type Db } from '../lib/db.ts';
import { BookingError, createBooking, effectiveMode, hostsOf, listSlots, type CalendarPort, type EventType } from '../lib/booking.ts';
import { calendarPort, rateLimited, withMessage } from '../lib/server.ts';
import { SlotPicker, type Choice } from './SlotPicker.tsx';
import { Message } from './Message.tsx';
import { guestFromForm, type Question } from '../lib/guest.ts';
import { whatsappConfigured } from '../lib/whatsapp.ts';
import { PersonPicker } from './PersonPicker.tsx';

const LOCATION = { meet: 'Google Meet', phone: 'Telefon', address: 'Yüz yüze' } as const;

type Resolved = {
  db: Db;
  company: { id: number; name: string; slug: string; assignment: 'auto' | 'choose'; questions: Question[] };
  entries: { type: EventType; personId?: number; who: string }[];
  personName?: string;
  people: [slug: string, name: string][];
};

async function resolve(companySlug: string, personSlug?: string): Promise<Resolved | null> {
  const db = await getDb();
  const [company] = await db.query('SELECT id, name, slug, assignment, questions FROM companies WHERE slug = $1 AND active', [companySlug]);
  if (!company) return null;
  const types = await db.query<EventType>(
    'SELECT * FROM event_types WHERE company_id = $1 AND active ORDER BY duration_min, id',
    [company.id],
  );
  const entries: { type: EventType; personId?: number; who: string }[] = [];
  let personName: string | undefined;
  // "choose" şirketinde, kişi henüz seçilmemişse gösterilecek liste.
  const people = new Map<string, string>();
  const choosing = !personSlug && company.assignment === 'choose';
  for (const type of types) {
    const hosts = await hostsOf(db.query, type);
    if (personSlug) {
      const person = hosts.find((h) => h.slug === personSlug);
      if (!person || type.mode === 'collective') continue;
      personName = person.name;
      entries.push({ type: { ...type, mode: 'single' }, personId: person.id, who: person.name });
    } else if (hosts.length) {
      const mode = effectiveMode(type.mode, company.assignment);
      if (choosing && mode === 'single') for (const h of hosts) people.set(h.slug, h.name);
      const who = mode === 'collective' ? hosts.map((h) => h.name).join(', ') : '';
      entries.push({ type: { ...type, mode }, who });
    }
  }
  if (personSlug && !entries.length) return null;
  // Tek aday varsa seçtirmeye gerek yok.
  if (people.size === 1 && !entries.some((e) => e.type.mode === 'collective')) return resolve(companySlug, [...people.keys()][0]);
  return { db, company, entries, personName, people: choosing ? [...people] : [] };
}

/** Aynı istekte aynı kişinin takvimi her süre için yeniden sorulmasın. */
function cached(port: CalendarPort | null): CalendarPort | null {
  if (!port) return null;
  const memo = new Map<string, ReturnType<CalendarPort['freeBusy']>>();
  return {
    ...port,
    freeBusy: (userId, from, to) => {
      const key = `${userId}:${from}:${to}`;
      if (!memo.has(key)) memo.set(key, port.freeBusy(userId, from, to));
      return memo.get(key)!;
    },
  };
}

export async function CombinedBooking({
  companySlug,
  personSlug,
  error,
}: {
  companySlug: string;
  personSlug?: string;
  error?: string;
}) {
  const found = await resolve(companySlug, personSlug);
  if (!found) notFound();
  const { db, company, entries, personName, people } = found;
  if (people.length > 0) {
    return (
      <PersonPicker
        company={company.name}
        title="Kiminle görüşmek istersiniz?"
        people={people.map(([slug, name]) => ({ name, href: `/${companySlug}/${slug}` }))}
        // Herkesin birlikte katıldığı görüşmeler kişi seçimi gerektirmez.
        extra={entries
          .filter((e) => e.type.mode === 'collective')
          .map((e) => ({ name: `${e.type.name} · ${e.who}`, href: `/${companySlug}/${e.type.slug}` }))}
      />
    );
  }
  // Tek aday varsa resolve o kişinin sayfasını döndürür; gönderim de aynı kapsamda doğrulanır.
  const here = personSlug ? `/${companySlug}/${personSlug}` : `/${companySlug}`;
  const port = cached(await calendarPort());
  const now = Date.now();

  const choices: Choice[] = [];
  for (const { type, personId, who } of entries) {
    const slots = await listSlots(db, port, type, { personId, now });
    choices.push({
      id: type.id,
      name: type.name,
      duration: type.duration_min,
      detail: [LOCATION[type.location_kind], who].filter(Boolean).join(' · '),
      slots: slots.map((s) => s.start),
    });
  }

  async function book(form: FormData) {
    'use server';
    const fresh = await resolve(companySlug, personSlug);
    // Gelen tür numarası yalnızca bu sayfada sunulanlardan biri olabilir.
    const entry = fresh?.entries.find((e) => e.type.id === Number(form.get('type')));
    if (!fresh || !entry) notFound();
    if (form.get('website')) redirect(here);
    if (await rateLimited('rezervasyon')) redirect(withMessage(here, 'hata', 'Çok fazla deneme. Biraz sonra tekrar deneyin.'));
    let target: string;
    try {
      const result = await createBooking(fresh.db, await calendarPort(), {
        type: entry.type,
        personId: entry.personId,
        start: Number(form.get('start')),
        guest: guestFromForm(form, fresh.company.questions),
      });
      target = `/randevu/${result.token}?yeni=1${result.syncFailed ? '&davet=0' : ''}${result.sent.mail ? '&posta=1' : ''}${result.sent.whatsapp ? '&wa=1' : ''}`;
    } catch (cause) {
      if (!(cause instanceof BookingError)) throw cause;
      target = withMessage(here, 'hata', cause.message);
    }
    redirect(target);
  }

  const durations = [...new Set(entries.map((e) => e.type.duration_min))];

  return (
    <main className="mx-auto flex min-h-svh max-w-4xl flex-col justify-center px-4 py-12">
      <SlotPicker
        choices={choices}
        action={book}
        askGuest
        questions={company.questions}
        privacyHref={`/${companySlug}/aydinlatma`}
        consentHref={`/${companySlug}/acik-riza`}
        whatsappHref={whatsappConfigured() ? `/${companySlug}/whatsapp-riza` : undefined}
        submitLabel="Randevuyu onayla"
        notice={<Message hata={error} />}
        ticket={
          <>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-on-screen/75">{company.name}</p>
            <h1 className="mt-3 text-[26px] font-semibold leading-tight tracking-[-0.03em]">Görüşme planlayın</h1>
            <ul className="mt-6 space-y-3 text-sm text-on-screen/80 [&_li]:flex [&_li]:items-center [&_li]:gap-3 [&_svg]:size-4 [&_svg]:shrink-0">
              {durations.length > 0 && <li><Clock /> {durations.join(' / ')} dakika</li>}
              {personName && <li><Users /> {personName}</li>}
            </ul>
          </>
        }
      />
    </main>
  );
}
