import { cookies } from 'next/headers';
import Link from 'next/link';
import { Download, Search } from 'lucide-react';
import { ContactBoard, ContactCards, ContactList } from '../../../components/ContactViews.tsx';
import { Message } from '../../../components/Message.tsx';
import { RememberView } from '../../../components/RememberView.tsx';
import { SlideNav } from '../../../components/SlideNav.tsx';
import { Button, button, control, Empty, Field, PageTitle } from '../../../components/ui.tsx';
import { isSuperAdmin } from '../../../lib/admin.ts';
import { listContacts, STATUSES } from '../../../lib/crm.ts';
import { getDb } from '../../../lib/db.ts';
import { weekStrips } from '../../../lib/heat.ts';
import { requireUser } from '../../../lib/server.ts';

export const dynamic = 'force-dynamic';

const VIEWS = { liste: 'Liste', kart: 'Kartlar', pano: 'Pano' };
type View = keyof typeof VIEWS;
const VIEW_COOKIE = 'kontak-gorunum';

export default async function Contacts(props: {
  searchParams: Promise<{ gorunum?: string; q?: string; sirket?: string; durum?: string; bas?: string; bit?: string; tamam?: string }>;
}) {
  const { gorunum, q = '', sirket = '', durum = '', bas = '', bit = '', tamam } = await props.searchParams;
  const user = await requireUser();
  const db = await getDb();
  const contacts = await listContacts(db, user, { search: q, companyId: Number(sirket) || undefined, status: durum, from: bas, to: bit });
  const companies = isSuperAdmin(user)
    ? await db.query('SELECT id, name FROM companies ORDER BY name')
    : await db.query(
        `SELECT c.id, c.name FROM companies c JOIN memberships m ON m.company_id = c.id
          WHERE m.user_id = $1 AND c.active ORDER BY c.name`,
        [user.id],
      );
  const filtered = Boolean(q || sirket || durum || bas || bit);
  const query = new URLSearchParams({ q, sirket, durum, bas, bit }).toString();
  // Adresteki seçim, yoksa en son kullanılan görünüm.
  const wanted = gorunum ?? (await cookies()).get(VIEW_COOKIE)?.value ?? '';
  const view: View = Object.hasOwn(VIEWS, wanted) ? (wanted as View) : 'liste';
  const strips = weekStrips(
    await db.query<{ contact_id: number; starts_at: Date }>(
      `SELECT contact_id, starts_at FROM bookings
        WHERE contact_id = ANY($1::int[]) AND status = 'confirmed' AND starts_at > now() - interval '11 weeks'`,
      [contacts.map((c) => c.id)],
    ),
    user.timezone,
  );

  return (
    <>
      <RememberView name={VIEW_COOKIE} value={view} />
      <Message tamam={tamam} />
      <PageTitle
        title="Kontaklar"
        action={
          contacts.some((c) => c.can_manage) && (
            <a className={button({ variant: 'outline', size: 'sm' })} href={`/api/kontaklar/csv?${query}`} download>
              <Download /> CSV indir
            </a>
          )
        }
      >
        Randevu alan herkes burada birikir.
      </PageTitle>

      <SlideNav
        label="Görünüm"
        active={Object.keys(VIEWS).indexOf(view)}
        items={Object.entries(VIEWS).map(([id, text]) => ({ href: `/panel/kontaklar?${query}&gorunum=${id}`, text }))}
      />

      <form key={query} className="mb-6 grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_11rem_10rem_auto]">
        <input className={control} type="search" name="q" defaultValue={q} placeholder="Ad, e-posta, telefon, kurum" aria-label="Ara" />
        <input type="hidden" name="gorunum" value={view} />
        <select className={control} name="sirket" defaultValue={sirket} aria-label="Şirket">
          <option value="">Tüm şirketler</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select className={control} name="durum" defaultValue={durum} aria-label="Durum">
          <option value="">Tüm durumlar</option>
          {Object.entries(STATUSES).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
        <Button className="h-11"><Search /> Ara</Button>
        <div className="flex flex-wrap items-end gap-3 sm:col-span-full">
          <Field label="Randevu tarihi: başlangıç" className="flex-1 sm:max-w-52">
            <input className={control} type="date" name="bas" defaultValue={bas} />
          </Field>
          <Field label="Bitiş" className="flex-1 sm:max-w-52">
            <input className={control} type="date" name="bit" defaultValue={bit} />
          </Field>
          {filtered && (
            <Link className={button({ variant: 'ghost' })} href="/panel/kontaklar">Temizle</Link>
          )}
        </div>
      </form>

      {contacts.length ? (
        view === 'kart' ? (
          <ContactCards contacts={contacts} strips={strips} />
        ) : view === 'pano' ? (
          <ContactBoard contacts={contacts} />
        ) : (
          <ContactList contacts={contacts} strips={strips} />
        )
      ) : (
        <Empty title={filtered ? 'Eşleşen kontak yok' : 'Henüz kontak yok'}>
          {filtered ? <Link className="underline" href="/panel/kontaklar">Filtreleri temizle</Link> : 'İlk randevu alındığında kişi burada görünür.'}
        </Empty>
      )}
      {contacts.length === 1000 && <p className="mt-3 text-sm text-ink-3">İlk 1000 kayıt gösteriliyor; arama ile daraltın.</p>}
    </>
  );
}
