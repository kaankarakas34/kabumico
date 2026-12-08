// Panelden elle randevu oluşturma (telefonla arayan, yüz yüze konuşulan kişi vb.).
import { DateTime } from 'luxon';
import { redirect } from 'next/navigation';
import { KeepForm } from '../../../components/KeepForm.tsx';
import { SlotGridField } from '../../../components/SlotGridField.tsx';
import { Card, control, Empty, Field, PageTitle } from '../../../components/ui.tsx';
import { BookingError, createManualBooking, hostsOf, type EventType } from '../../../lib/booking.ts';
import { getDb } from '../../../lib/db.ts';
import { busyHalfHours } from '../../../lib/heat.ts';
import { googleConfigured } from '../../../lib/google.ts';
import { calendarPort, requireUser, withMessage } from '../../../lib/server.ts';
import { manualChoices } from '../../../lib/team.ts';

export const dynamic = 'force-dynamic';

async function create(_previous: string | null, form: FormData): Promise<string | null> {
  'use server';
  const user = await requireUser();
  const db = await getDb();
  const text = (key: string) => String(form.get(key) ?? '').trim();
  let target: string;
  try {
    const [typeId, userId] = text('choice').split(':').map(Number);
    // Seçim sunucuda yeniden denetlenir: yalnızca kullanıcının yetkili olduğu çiftler kabul edilir.
    if (!(await manualChoices(db, user)).some((c) => c.type_id === typeId && c.user_id === userId)) {
      throw new BookingError('Görüşme türünü seçin.');
    }
    const [type] = await db.query<EventType>('SELECT * FROM event_types WHERE id = $1', [typeId]);
    const hostIds = userId ? [userId] : (await hostsOf(db.query, type)).map((h) => h.id);
    const start = DateTime.fromISO(`${text('date')}T${text('time')}`, { zone: user.timezone });
    const result = await createManualBooking(db, await calendarPort(), {
      type,
      hostIds,
      start: start.isValid ? start.toMillis() : NaN,
      force: form.get('force') === 'on',
      guest: {
        name: text('name'),
        lastName: text('lastName').slice(0, 80),
        email: text('email'),
        phone: text('phone').slice(0, 40),
        organization: text('organization').slice(0, 120),
        note: text('note'),
      },
    });
    target = withMessage(
      '/panel/takvim?hafta=' + start.toISODate(),
      result.syncFailed ? 'hata' : 'tamam',
      result.syncFailed
        ? 'Randevu kaydedildi ama davet gönderilemedi: kişinin Google Takvim bağlantısını kontrol edin.'
        : googleConfigured()
          ? 'Randevu oluşturuldu, davet e-postası gönderildi.'
          : 'Randevu oluşturuldu.',
    );
  } catch (error) {
    if (!(error instanceof BookingError)) throw error;
    return error.message;
  }
  redirect(target);
}

export default async function NewBooking() {
  const user = await requireUser();
  const db = await getDb();
  const choices = await manualChoices(db, user);
  const now = DateTime.now().setZone(user.timezone);

  // Ortak toplantıda (kişi 0) görüşme türündeki herkesin doluluğu birlikte gösterilir.
  const grid = await Promise.all(
    choices.map(async (c) => ({
      value: `${c.type_id}:${c.user_id}`,
      label: `${c.company_name} · ${c.type_name} (${c.duration_min} dk) · ${c.user_name}`,
      duration: c.duration_min,
      hosts: c.user_id
        ? [c.user_id]
        : (await hostsOf(db.query, (await db.query<EventType>('SELECT * FROM event_types WHERE id = $1', [c.type_id]))[0]!)).map((h) => h.id),
    })),
  );
  // Yalnızca zaman aralıkları okunur; ziyaretçi veya şirket bilgisi tarayıcıya gitmez.
  const upcoming = await db.query<{ user_id: number; starts_at: Date; ends_at: Date }>(
    `SELECT h.user_id, b.starts_at, b.ends_at FROM booking_hosts h JOIN bookings b ON b.id = h.booking_id
      WHERE h.user_id = ANY($1::int[]) AND b.status = 'confirmed' AND b.ends_at > now()`,
    [[...new Set(grid.flatMap((c) => c.hosts))]],
  );

  return (
    <>
      <PageTitle title="Yeni randevu">Telefonla veya yüz yüze konuştuğunuz kişi için siz girin.</PageTitle>
      {choices.length ? (
        <Card className="p-5">
          <KeepForm action={create} className="grid gap-4 sm:grid-cols-2" submitLabel="Randevuyu oluştur" pendingLabel="Oluşturuluyor...">
            <SlotGridField
              choices={grid}
              busy={busyHalfHours(upcoming, user.timezone)}
              now={now.toFormat('yyyy-MM-dd HH:mm')}
              monday={now.startOf('week').toISODate()!}
              zone={user.timezone}
            />
            <Field label="Ad"><input className={control} name="name" required maxLength={80} /></Field>
            <Field label="Soyad"><input className={control} name="lastName" maxLength={80} /></Field>
            <Field label="E-posta"><input className={control} name="email" type="email" required maxLength={200} /></Field>
            <Field label="Telefon"><input className={control} name="phone" type="tel" maxLength={40} /></Field>
            <Field label="Şirket / kurum" className="sm:col-span-2"><input className={control} name="organization" maxLength={120} /></Field>
            <Field label="Not" className="sm:col-span-2"><textarea className={`${control} h-20 py-2`} name="note" maxLength={1000} /></Field>
            <label className="flex items-start gap-2 text-sm text-ink-2 sm:col-span-2">
              <input type="checkbox" name="force" className="mt-1 accent-primary" />
              Google Takvim’de dolu görünse de oluştur
            </label>
            <p className="text-xs text-ink-3 sm:col-span-2">
              Çalışma saati sınırı uygulanmaz. Kişiye davet e-postası gider. Elle girilen kayıtta KVKK onayı ve pazarlama izni
              oluşmaz; aydınlatma metnini kişiye ayrıca iletin.
            </p>
          </KeepForm>
        </Card>
      ) : (
        <Empty title="Randevu girebileceğiniz bir görüşme türü yok">Önce şirket sayfasından kişileri görüşme türlerine ekleyin.</Empty>
      )}
    </>
  );
}
