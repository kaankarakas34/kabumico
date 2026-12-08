// Kontakların üç görünümü: saat ekranı listesi, kartlar, durum panosu. Görünüm globals.css içindeki .crm-* sınıflarında.
import Link from 'next/link';
import { Mail, Phone } from 'lucide-react';
import { STATUSES, type Contact, type Status } from '../lib/crm.ts';
import { Digits } from './Digits.tsx';
import { Badge, button, Card, cn } from './ui.tsx';

type Props = { contacts: Contact[]; strips: Map<number, number[]> };

const fullName = (c: Contact) => `${c.first_name} ${c.last_name}`.trim();
const href = (c: Contact) => `/panel/kontaklar/${c.id}`;

function Initials({ contact }: { contact: Contact }) {
  const letters = fullName(contact).split(/\s+/).slice(0, 2).map((p) => p.charAt(0).toLocaleUpperCase('tr')).join('');
  return <span aria-hidden="true" className="crm-avatar">{letters}</span>;
}

function Lamp({ status }: { status: Status }) {
  return (
    <span className="crm-lamp" data-status={status}>
      <i aria-hidden="true" />
      {STATUSES[status]}
    </span>
  );
}

function Strip({ weeks = Array<number>(10).fill(0) }: { weeks?: number[] }) {
  const total = weeks.reduce((a, b) => a + b, 0);
  const label = `Son 10 haftada ${total} görüşme`;
  return (
    <span className="crm-strip" role="img" aria-label={label} title={label}>
      {weeks.map((count, i) => <i key={i} data-level={Math.min(3, count)} />)}
    </span>
  );
}

function Count({ value }: { value: number }) {
  return (
    <span className="crm-count" role="img" aria-label={`${value} randevu`} title={`${value} randevu`}>
      <Digits value={String(value).padStart(2, '0')} className="h-4" />
    </span>
  );
}

export function ContactList({ contacts, strips }: Props) {
  return (
    <ul className="heat p-1.5! text-sm!">
      {contacts.map((c) => (
        <li key={c.id} className="border-lime/10 not-first:border-t">
          <Link href={href(c)} className="flex items-center gap-3 rounded-xl p-2.5 transition-colors hover:bg-lime/10">
            <Initials contact={c} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold text-[#eef5ea]">{fullName(c)}</span>
              <span className="block truncate text-xs">{[c.company_name, c.email, c.phone, c.organization].filter(Boolean).join(' · ')}</span>
            </span>
            {c.consent && <Badge signal>İzinli</Badge>}
            <span className="hidden md:inline-flex"><Strip weeks={strips.get(c.id)} /></span>
            <span className="hidden w-24 sm:block"><Lamp status={c.status} /></span>
            <Count value={c.booking_count} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function ContactCards({ contacts, strips }: Props) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-3">
      {contacts.map((c) => (
        <li key={c.id} className="min-w-0">
          <Card className="flex h-full flex-col gap-3 p-3.5">
            <Link href={href(c)} className="flex items-center gap-3">
              <Initials contact={c} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold hover:underline">{fullName(c)}</span>
                <span className="block truncate text-xs text-ink-3">{c.company_name}</span>
              </span>
              <Count value={c.booking_count} />
            </Link>
            <p className="min-h-9 text-xs break-words text-ink-3">
              {c.email}
              {c.phone && <><br />{c.phone}</>}
              {c.organization && <><br />{c.organization}</>}
            </p>
            <div className="heat mt-auto flex items-center justify-between gap-2 px-2.5! py-2!">
              <Lamp status={c.status} />
              <Strip weeks={strips.get(c.id)} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a className={button({ variant: 'outline', size: 'sm' })} href={`mailto:${c.email}`}><Mail /> E-posta</a>
              {c.phone && <a className={button({ variant: 'outline', size: 'sm' })} href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}><Phone /> Ara</a>}
              {c.consent && <Badge signal>İzinli</Badge>}
            </div>
          </Card>
        </li>
      ))}
    </ul>
  );
}

export function ContactBoard({ contacts }: Pick<Props, 'contacts'>) {
  return (
    <div data-wide className="grid auto-cols-[minmax(10rem,1fr)] grid-flow-col gap-2.5 overflow-x-auto pb-2">
      {(Object.keys(STATUSES) as Status[]).map((status) => {
        const list = contacts.filter((c) => c.status === status);
        return (
          <section key={status} aria-label={STATUSES[status]} className="flex min-w-0 flex-col gap-2">
            <h2 className="heat flex items-center justify-between px-2.5! py-1.5!">
              <Lamp status={status} />
              <span>{list.length}</span>
            </h2>
            {list.map((c) => (
              <Link key={c.id} href={href(c)} className={cn('block rounded-xl bg-paper p-2.5 shadow-card transition-colors hover:bg-wash')}>
                <span className="block truncate text-[13px] font-semibold">{fullName(c)}</span>
                <span className="block truncate text-[11px] text-ink-3">{c.company_name} · {c.booking_count} randevu</span>
              </Link>
            ))}
          </section>
        );
      })}
    </div>
  );
}
