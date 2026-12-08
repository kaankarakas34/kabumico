import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeft, Mail, Phone } from 'lucide-react';
import { Digits, Lcd } from '../../../../components/Digits.tsx';
import { Message } from '../../../../components/Message.tsx';
import { Outcome } from '../../../../components/Outcome.tsx';
import { Badge, Button, button, Card, cn, control, Empty, Field, PageTitle, SectionTitle } from '../../../../components/ui.tsx';
import { InputError } from '../../../../lib/admin.ts';
import { addNote, deleteContact, getContact, STATUSES, updateContact, withdrawConsent } from '../../../../lib/crm.ts';
import { getDb } from '../../../../lib/db.ts';
import { requireUser, withMessage } from '../../../../lib/server.ts';

export const dynamic = 'force-dynamic';

export default async function ContactDetail(props: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ hata?: string; tamam?: string }>;
}) {
  const id = Number((await props.params).id);
  const { hata, tamam } = await props.searchParams;
  const user = await requireUser();
  const found = await getContact(await getDb(), user, id);
  if (!found) notFound();
  const { contact, bookings, notes } = found;
  const here = `/panel/kontaklar/${id}`;
  const dayOf = (value: Date | string) =>
    new Date(value).toLocaleDateString('tr-TR', { dateStyle: 'medium', timeZone: 'Europe/Istanbul' });
  const clockOf = (value: Date | string) =>
    new Date(value).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });
  // Küçük kayıt zamanları: tarih yazı, saat dijital.
  const when = (value: Date | string) => (
    <>
      {dayOf(value)} <Digits value={clockOf(value)} className="ml-1 h-2.5" />
    </>
  );

  // Yetki her işlemde crm katmanında yeniden denetlenir.
  async function save(form: FormData) {
    'use server';
    const current = await requireUser();
    const db = await getDb();
    let target = withMessage(here, 'tamam', 'Kontak güncellendi.');
    try {
      await updateContact(db, current, id, {
        firstName: String(form.get('firstName') ?? ''),
        lastName: String(form.get('lastName') ?? ''),
        phone: String(form.get('phone') ?? ''),
        organization: String(form.get('organization') ?? ''),
        status: String(form.get('status') ?? ''),
      });
    } catch (error) {
      if (!(error instanceof InputError)) throw error;
      target = withMessage(here, 'hata', error.message);
    }
    redirect(target);
  }

  async function note(form: FormData) {
    'use server';
    const current = await requireUser();
    let target = here;
    try {
      await addNote(await getDb(), current, id, String(form.get('body') ?? ''));
    } catch (error) {
      if (!(error instanceof InputError)) throw error;
      target = withMessage(here, 'hata', error.message);
    }
    redirect(target);
  }

  async function withdraw() {
    'use server';
    const current = await requireUser();
    await withdrawConsent(await getDb(), current, id);
    redirect(withMessage(here, 'tamam', 'Pazarlama rızası geri alındı olarak işaretlendi.'));
  }

  async function remove(form: FormData) {
    'use server';
    const current = await requireUser();
    let target = withMessage('/panel/kontaklar', 'tamam', 'Kontak ve kişisel bilgileri silindi.');
    try {
      if (form.get('confirm') !== 'on') throw new InputError('Silmek için onay kutusunu işaretleyin.');
      await deleteContact(await getDb(), current, id);
    } catch (error) {
      if (!(error instanceof InputError)) throw error;
      target = withMessage(here, 'hata', error.message);
    }
    redirect(target);
  }

  return (
    <>
      <Link href="/panel/kontaklar" className={cn(button({ variant: 'ghost', size: 'sm' }), '-ml-3 mb-4')}>
        <ArrowLeft /> Kontaklar
      </Link>
      <Message hata={hata} tamam={tamam} />
      <PageTitle
        title={`${contact.first_name} ${contact.last_name}`}
        action={
          <div className="flex gap-2">
            <a className={button({ variant: 'outline', size: 'sm' })} href={`mailto:${contact.email}`}><Mail /> E-posta</a>
            {contact.phone && (
              <a className={button({ variant: 'outline', size: 'sm' })} href={`tel:${contact.phone.replace(/[^\d+]/g, '')}`}><Phone /> Ara</a>
            )}
          </div>
        }
      >
        {contact.email} · {contact.company_name}
      </PageTitle>

      <Card className="p-5">
        {/* key: kayıttan sonra alanlar yeni değerlerle yeniden kurulsun */}
        <form action={save} key={JSON.stringify(contact)} className="grid gap-4 sm:grid-cols-2">
          <Field label="Ad"><input className={control} name="firstName" required maxLength={80} defaultValue={contact.first_name} /></Field>
          <Field label="Soyad"><input className={control} name="lastName" maxLength={80} defaultValue={contact.last_name} /></Field>
          <Field label="Telefon"><input className={control} name="phone" type="tel" maxLength={40} defaultValue={contact.phone} /></Field>
          <Field label="Şirket / kurum"><input className={control} name="organization" maxLength={120} defaultValue={contact.organization} /></Field>
          <Field label="Durum">
            <select className={control} name="status" defaultValue={contact.status}>
              {Object.entries(STATUSES).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </Field>
          <Button className="h-11 self-end">Kaydet</Button>
        </form>
      </Card>

      <SectionTitle>Pazarlama izni</SectionTitle>
      <Card className="flex flex-wrap items-center gap-3 p-4">
        <p className="flex-1 text-sm">
          {contact.consent ? 'Açık rıza var: duyuru ve tanıtım gönderilebilir.' : 'Açık rıza yok: duyuru ve tanıtım göndermeyin.'}
        </p>
        {contact.consent && (
          <form action={withdraw}>
            <Button variant="outline" size="sm">Rızayı geri al</Button>
          </form>
        )}
      </Card>

      <SectionTitle count={notes.length}>Notlar</SectionTitle>
      <Card className="divide-y divide-line">
        <form action={note} className="p-4">
          <textarea className={cn(control, 'mt-0 h-24 py-2')} name="body" required maxLength={2000} placeholder="Görüşmeden ne çıktı, sırada ne var?" aria-label="Yeni not" />
          <Button size="sm" className="mt-3">Not ekle</Button>
        </form>
        {notes.map((n, i) => (
          <div key={i} className="p-4">
            <p className="whitespace-pre-wrap break-words">{n.body}</p>
            <p className="mt-1 text-xs text-ink-3">{n.author ?? 'Silinmiş kullanıcı'} · {when(n.created_at)}</p>
          </div>
        ))}
      </Card>

      <SectionTitle count={bookings.length}>Randevular</SectionTitle>
      {bookings.length ? (
        <Card className="divide-y divide-line">
          {bookings.map((b) => (
            <div key={b.id} className="p-4">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="flex items-center gap-3 text-sm">
                  <Lcd value={clockOf(b.starts_at)} />
                  {dayOf(b.starts_at)}
                </span>
                <span className="flex-1 font-medium">{b.type_name}</span>
                <span className="text-sm text-ink-3">{b.hosts}</span>
                {b.status === 'cancelled' && <Badge>İptal</Badge>}
                {b.attendance && <Badge solid>{b.attendance === 'geldi' ? 'Geldi' : 'Gelmedi'}</Badge>}
              </div>
              {b.status === 'confirmed' && new Date(b.starts_at).getTime() <= Date.now() && (
                <Outcome id={b.id} attendance={b.attendance} note={b.outcome_note} back={here} />
              )}
              {b.privacy_ack_at && (
                <p className="mt-1 text-xs text-ink-3">Aydınlatma metni onayı: {when(b.privacy_ack_at)}</p>
              )}
              {b.consent_at && (
                <details className="mt-1 text-xs text-ink-3">
                  <summary className="cursor-pointer">Açık rıza verildi: {when(b.consent_at)}</summary>
                  <p className="mt-2 whitespace-pre-wrap rounded-lg bg-wash p-3">{b.consent_text}</p>
                </details>
              )}
              {(b.guest_note || b.answers.length > 0) && (
                <dl className="mt-3 space-y-2 rounded-lg bg-wash p-3 text-sm">
                  {b.answers.map((a: { question: string; answer: string }, i: number) => (
                    <div key={i}>
                      <dt className="text-xs text-ink-3">{a.question}</dt>
                      <dd className="break-words">{a.answer}</dd>
                    </div>
                  ))}
                  {b.guest_note && (
                    <div>
                      <dt className="text-xs text-ink-3">Not</dt>
                      <dd className="break-words">{b.guest_note}</dd>
                    </div>
                  )}
                </dl>
              )}
            </div>
          ))}
        </Card>
      ) : (
        <Empty title="Randevu yok" />
      )}

      {contact.can_manage && (
        <details className="mt-10 text-sm">
          <summary className="cursor-pointer text-ink-3 hover:text-ink">Kontağı sil</summary>
          <form action={remove} className="mt-3 space-y-3 rounded-xl border border-line-strong p-4">
            <label className="flex items-start gap-2">
              <input type="checkbox" name="confirm" required className="mt-1 accent-primary" />
              Bu kişinin bilgileri, notları ve randevulardaki kimlik bilgileri kalıcı olarak silinsin. Geri alınamaz.
            </label>
            <Button size="sm">Kalıcı olarak sil</Button>
          </form>
        </details>
      )}
    </>
  );
}
