import { redirect } from 'next/navigation';
import { addMember, InputError, isSuperAdmin, removeMember, saveEventType } from '../../../../lib/admin.ts';
import { readWebhookSecret, recentWebhooks, retryWebhook, rotateWebhookSecret, saveWebhook, sendPing } from '../../../../lib/webhooks.ts';
import { appUrl } from '../../../../lib/google.ts';
import { requireCompanyAdmin, withMessage } from '../../../../lib/server.ts';
import { formatQuestions, parseQuestions } from '../../../../lib/guest.ts';
import { DOCS, isDraft, LEGAL_FIELDS, rawDoc, renderDoc, type DocKind } from '../../../../lib/privacy.ts';
import { Digits, Lcd } from '../../../../components/Digits.tsx';
import { Message } from '../../../../components/Message.tsx';
import { ExternalLink, Plus, UserPlus } from 'lucide-react';
import { CopyButton } from '../../../../components/client.tsx';
import { Avatar, Badge, Button, button, Card, cn, control, Empty, Field, PageTitle, SectionTitle } from '../../../../components/ui.tsx';

export const dynamic = 'force-dynamic';

// Webhook adresi şirketin dışına istek attırdığı için yalnızca süper admin değiştirir.
// Bileşenin dışında durmalı: 'use server' işlemleri içeriden bir fonksiyonu taşıyamaz.
async function hookAction(
  slug: string,
  form: FormData,
  work: (ctx: Awaited<ReturnType<typeof requireCompanyAdmin>>, form: FormData) => Promise<string>,
) {
  const here = `/panel/sirket/${slug}`;
  const ctx = await requireCompanyAdmin(slug);
  if (!isSuperAdmin(ctx.user)) redirect(withMessage(here, 'hata', 'Bu işlem yalnızca sistem yöneticisine açıktır.'));
  let target: string;
  try {
    target = withMessage(here, 'tamam', await work(ctx, form));
  } catch (error) {
    if (!(error instanceof InputError)) throw error;
    target = withMessage(here, 'hata', error.message);
  }
  redirect(target);
}

export default async function CompanyAdmin(props: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ hata?: string; tamam?: string }>;
}) {
  const { slug } = await props.params;
  const { hata, tamam } = await props.searchParams;
  const { user, db, company } = await requireCompanyAdmin(slug);
  const here = `/panel/sirket/${slug}`;
  const superAdmin = isSuperAdmin(user);
  const [hook] = await db.query('SELECT webhook_url, webhook_secret FROM companies WHERE id = $1', [company.id]);
  const hookEvents = hook.webhook_url ? await recentWebhooks(db, company.id) : [];
  const hookSecret = superAdmin ? readWebhookSecret(hook.webhook_secret) : '';

  const members = await db.query(
    `SELECT u.id, u.name, u.email, m.role, c.google_email, c.broken FROM memberships m
       JOIN users u ON u.id = m.user_id
       LEFT JOIN calendar_connections c ON c.user_id = u.id
      WHERE m.company_id = $1 ORDER BY u.name`,
    [company.id],
  );
  const types = await db.query(
    `SELECT t.*, ARRAY(SELECT user_id FROM event_type_hosts WHERE event_type_id = t.id) AS hosts
       FROM event_types t WHERE company_id = $1 ORDER BY duration_min, id`,
    [company.id],
  );
  const upcoming = await db.query(
    `SELECT b.id, b.starts_at, b.guest_name, t.name AS type_name,
            (SELECT string_agg(u.name, ', ') FROM booking_hosts h JOIN users u ON u.id = h.user_id WHERE h.booking_id = b.id) AS hosts
       FROM bookings b JOIN event_types t ON t.id = b.event_type_id
      WHERE b.company_id = $1 AND b.status = 'confirmed' AND b.ends_at > now() ORDER BY b.starts_at LIMIT 100`,
    [company.id],
  );

  // Her işlem yetkiyi yeniden kontrol eder ve yalnızca kendi şirketinin kayıtlarına dokunur.
  async function invite(form: FormData) {
    'use server';
    const ctx = await requireCompanyAdmin(slug);
    let target = withMessage(here, 'tamam', 'Kişi eklendi. Giriş için sistem yöneticisinin şifre vermesi gerekir (Google bağlıysa Google ile de girebilir).');
    try {
      const role = form.get('role') === 'admin' ? 'admin' : 'member';
      await addMember(ctx.db, ctx.company.id, String(form.get('email')), String(form.get('name')), role);
    } catch (error) {
      if (!(error instanceof InputError)) throw error;
      target = withMessage(here, 'hata', error.message);
    }
    redirect(target);
  }

  async function remove(form: FormData) {
    'use server';
    const ctx = await requireCompanyAdmin(slug);
    await removeMember(ctx.db, ctx.company.id, Number(form.get('userId')));
    redirect(withMessage(here, 'tamam', 'Kişi şirketten çıkarıldı.'));
  }

  async function saveType(form: FormData) {
    'use server';
    const ctx = await requireCompanyAdmin(slug);
    let target = withMessage(here, 'tamam', 'Toplantı tipi kaydedildi.');
    try {
      await saveEventType(
        ctx.db,
        ctx.company.id,
        {
          name: String(form.get('name') ?? ''),
          description: String(form.get('description') ?? ''),
          durationMin: Number(form.get('duration')),
          bufferMin: Number(form.get('buffer')),
          minNoticeMin: Number(form.get('notice')) * 60,
          maxDays: Number(form.get('maxDays')),
          mode: String(form.get('mode')),
          locationKind: String(form.get('locationKind')),
          locationDetail: String(form.get('locationDetail') ?? ''),
          hostIds: form.getAll('hosts').map(Number),
        },
        Number(form.get('id')) || undefined,
      );
    } catch (error) {
      if (!(error instanceof InputError)) throw error;
      target = withMessage(here, 'hata', error.message);
    }
    redirect(target);
  }

  async function toggleType(form: FormData) {
    'use server';
    const ctx = await requireCompanyAdmin(slug);
    await ctx.db.query('UPDATE event_types SET active = NOT active WHERE id = $1 AND company_id = $2', [
      Number(form.get('id')),
      ctx.company.id,
    ]);
    redirect(here);
  }

  async function saveAssignment(form: FormData) {
    'use server';
    const ctx = await requireCompanyAdmin(slug);
    const assignment = form.get('assignment') === 'choose' ? 'choose' : 'auto';
    await ctx.db.query('UPDATE companies SET assignment = $1 WHERE id = $2', [assignment, ctx.company.id]);
    redirect(withMessage(here, 'tamam', 'Dağıtım ayarı kaydedildi.'));
  }

  async function saveHook(form: FormData) {
    'use server';
    await hookAction(slug, form, async (ctx, f) => {
      await saveWebhook(ctx.db, ctx.company.id, String(f.get('url') ?? ''));
      return String(f.get('url') ?? '').trim() ? 'Webhook kaydedildi.' : 'Webhook kapatıldı.';
    });
  }

  async function pingHook(form: FormData) {
    'use server';
    await hookAction(slug, form, async (ctx) => {
      await sendPing(ctx.db, ctx.company.id);
      return 'Test gönderildi, alıcı 2xx ile cevap verdi.';
    });
  }

  async function rotateHook(form: FormData) {
    'use server';
    await hookAction(slug, form, async (ctx) => {
      await rotateWebhookSecret(ctx.db, ctx.company.id);
      return 'Yeni anahtar üretildi. Alıcı tarafta da güncelleyin.';
    });
  }

  async function retryHook(form: FormData) {
    'use server';
    await hookAction(slug, form, async (ctx, f) => {
      await retryWebhook(ctx.db, ctx.company.id, Number(f.get('eventId')));
      return 'Olay yeniden denenecek.';
    });
  }

  async function saveQuestions(form: FormData) {
    'use server';
    const ctx = await requireCompanyAdmin(slug);
    const questions = parseQuestions(String(form.get('questions') ?? ''));
    await ctx.db.query('UPDATE companies SET questions = $1 WHERE id = $2', [JSON.stringify(questions), ctx.company.id]);
    redirect(withMessage(here, 'tamam', 'Form soruları kaydedildi.'));
  }

  async function saveLegal(form: FormData) {
    'use server';
    const ctx = await requireCompanyAdmin(slug);
    const legal = Object.fromEntries(
      LEGAL_FIELDS.map((f) => [f.key, String(form.get(f.key) ?? '').replace(/[\[\]]/g, '').trim().slice(0, 300)]),
    );
    await ctx.db.query('UPDATE companies SET legal = $1 WHERE id = $2', [JSON.stringify(legal), ctx.company.id]);
    redirect(withMessage(here, 'tamam', 'KVKK bilgileri kaydedildi.'));
  }

  async function saveDoc(form: FormData) {
    'use server';
    const ctx = await requireCompanyAdmin(slug);
    const kind: DocKind = form.get('kind') === 'acik-riza' ? 'acik-riza' : 'aydinlatma';
    const { column, template, title } = DOCS[kind];
    const text = String(form.get('text') ?? '').replace(/\r\n/g, '\n').trim().slice(0, 20000);
    // Varsayılanla aynıysa boş saklanır; böylece taslak güncellenirse şirket de güncel hali görür.
    const stored = text === template(ctx.company.name) ? '' : text;
    // column yalnızca DOCS içindeki sabit iki sütun adından biri olabilir.
    await ctx.db.query(`UPDATE companies SET ${column} = $1 WHERE id = $2`, [stored, ctx.company.id]);
    redirect(withMessage(here, 'tamam', `${title} kaydedildi.`));
  }

  const typeForm = (type?: any) => (
    <form action={saveType} className="space-y-4">
      {type && <input type="hidden" name="id" value={type.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Ad"><input className={control} name="name" required maxLength={80} defaultValue={type?.name} /></Field>
        <Field label="Süre (dakika)">
          <input className={control} name="duration" type="number" min={5} max={480} required defaultValue={type?.duration_min ?? 30} list="sureler" />
        </Field>
        <Field label="Kimle">
          <select className={control} name="mode" defaultValue={type?.mode === 'collective' ? 'collective' : 'single'}>
            <option value="single">Kişilerden biri</option>
            <option value="collective">Seçilenlerin hepsi</option>
          </select>
        </Field>
        <Field label="Konum">
          <select className={control} name="locationKind" defaultValue={type?.location_kind ?? 'meet'}>
            <option value="meet">Google Meet</option>
            <option value="phone">Telefon</option>
            <option value="address">Adres</option>
          </select>
        </Field>
        <Field label="Telefon / adres"><input className={control} name="locationDetail" maxLength={200} defaultValue={type?.location_detail} /></Field>
        <Field label="Açıklama"><input className={control} name="description" maxLength={500} defaultValue={type?.description} /></Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Ara süre (dk)"><input className={control} name="buffer" type="number" min={0} max={240} required defaultValue={type?.buffer_min ?? 0} /></Field>
        <Field label="En erken (saat önce)"><input className={control} name="notice" type="number" min={0} max={720} required defaultValue={type ? type.min_notice_min / 60 : 4} step="any" /></Field>
        <Field label="Kaç gün ileriye"><input className={control} name="maxDays" type="number" min={1} max={60} required defaultValue={type?.max_days ?? 30} /></Field>
      </div>
      <fieldset>
        <legend className="mb-2 text-[13px] font-medium text-ink-2">Kişiler</legend>
        <div className="flex flex-wrap gap-2">
          {members.map((m) => (
            <label key={m.id} className="relative cursor-pointer">
              <input className="peer sr-only" type="checkbox" name="hosts" value={m.id} defaultChecked={type?.hosts.includes(m.id)} />
              <span className="inline-block rounded-full border border-line-strong px-3.5 py-1.5 text-sm font-medium transition-colors peer-checked:border-lime peer-checked:bg-lime peer-checked:text-on-lime peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2">
                {m.name}
              </span>
            </label>
          ))}
          {!members.length && <p className="text-sm text-ink-3">Önce kişi ekleyin.</p>}
        </div>
      </fieldset>
      <Button>Kaydet</Button>
    </form>
  );

  const summary = 'flex cursor-pointer list-none items-center gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden [&_svg]:size-4';

  return (
    <>
      <Message hata={hata} tamam={tamam} />
      <PageTitle
        title={company.name}
        action={
          <div className="flex gap-2">
            <a className={button({ variant: 'ghost', size: 'sm' })} href={`/${slug}`} target="_blank"><ExternalLink /> Sayfayı aç</a>
            <CopyButton value={`${appUrl()}/${slug}`} />
          </div>
        }
      >
        <span className="font-mono text-sm">/{slug}</span>
      </PageTitle>

      <SectionTitle>Randevu dağıtımı</SectionTitle>
      <form action={saveAssignment}>
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            ['auto', 'Sistem otomatik dağıtsın', 'Aynı saate kişi sayısı kadar randevu alınır; en az yüklü olana verilir.'],
            ['choose', 'Ziyaretçi kişiyi seçsin', 'Link açılınca önce kişi, sonra saat seçilir.'],
          ].map(([value, title, text]) => (
            <button
              key={value}
              name="assignment"
              value={value}
              aria-pressed={company.assignment === value}
              className={cn(
                'rounded-2xl p-5 text-left transition-colors',
                company.assignment === value ? 'bg-lime text-on-lime' : 'bg-paper shadow-card hover:bg-wash',
              )}
            >
              <span className="block font-semibold">{title}</span>
              <span className="mt-1 block text-sm opacity-60">{text}</span>
            </button>
          ))}
        </div>
      </form>

      <SectionTitle count={company.questions.length}>Randevu formu soruları</SectionTitle>
      <Card className="p-5">
        <p className="text-sm text-ink-3">
          Ad, soyad, e-posta, telefon, kurum ve not her zaman sorulur. Ek sorularınızı her satıra bir tane yazın (en fazla 8);
          zorunlu olanın sonuna * koyun.
        </p>
        <form action={saveQuestions} key={JSON.stringify(company.questions)}>
          <textarea
            className={cn(control, 'h-28 py-2')}
            name="questions"
            aria-label="Ek sorular"
            defaultValue={formatQuestions(company.questions)}
            placeholder={'Bizi nereden duydunuz? *\nHangi konuda görüşmek istiyorsunuz?'}
          />
          <Button size="sm" className="mt-3">Soruları kaydet</Button>
        </form>
      </Card>

      <SectionTitle>KVKK</SectionTitle>
      <Card className="divide-y divide-line">
        <details>
          <summary className={cn(summary, 'p-5')}>
            Şirket bilgileri
            <span className="text-ink-3">
              {LEGAL_FIELDS.filter((f) => company.legal[f.key]).length}/{LEGAL_FIELDS.length} dolu
            </span>
          </summary>
          <form action={saveLegal} key={JSON.stringify(company.legal)} className="grid gap-3 px-5 pb-5 sm:grid-cols-2">
            {LEGAL_FIELDS.map((f) => (
              <Field key={f.key} label={f.label}>
                <input className={control} name={f.key} maxLength={300} defaultValue={company.legal[f.key] ?? ''} />
              </Field>
            ))}
            <Button className="h-11 self-end">Bilgileri kaydet</Button>
          </form>
        </details>
        {(Object.keys(DOCS) as DocKind[]).map((kind) => (
          <div key={kind}>
            <div className="flex flex-wrap items-center gap-3 p-5">
              <p className="flex-1 text-sm font-medium">{DOCS[kind].title}</p>
              {isDraft(renderDoc(kind, company)) && <Badge solid>Eksik</Badge>}
              <a className={button({ variant: 'outline', size: 'sm' })} href={`/${slug}/${kind}`} target="_blank"><ExternalLink /> Metni gör</a>
            </div>
            <details>
              <summary className={cn(summary, 'px-5 pb-4 text-ink-2 hover:text-ink')}>Metni düzenle</summary>
              <form action={saveDoc} key={rawDoc(kind, company)} className="px-5 pb-5">
                <input type="hidden" name="kind" value={kind} />
                <textarea className={cn(control, 'h-96 py-2 text-sm leading-relaxed')} name="text" aria-label={DOCS[kind].title} maxLength={20000} defaultValue={rawDoc(kind, company)} />
                <p className="mt-2 text-xs text-ink-3">
                  İlk satır başlıktır. Köşeli parantezli yerler şirket bilgilerinden doldurulur. Tamamen silip kaydederseniz varsayılana döner.
                </p>
                <Button size="sm" className="mt-3">Metni kaydet</Button>
              </form>
            </details>
          </div>
        ))}
      </Card>
      <p className="mt-2 text-xs text-ink-3">
        Varsayılan metinler taslaktır; yayından önce hukukçuya kontrol ettirin. “Eksik” yazan metinde boş alan vardır.
      </p>

      <SectionTitle count={types.length}>Görüşme türleri</SectionTitle>
      <datalist id="sureler"><option value="30" /><option value="60" /></datalist>
      <div className="space-y-3">
        {types.map((type) => (
          <Card key={type.id}>
            <div className="flex flex-wrap items-center gap-4 p-5">
              <p className="w-14 shrink-0 text-center">
                <Digits value={String(type.duration_min)} className="h-6" />
                <span className="mt-1 block text-[11px] font-semibold uppercase text-ink-3">dk</span>
              </p>
              <div className="min-w-0 flex-1 basis-40 border-l border-line pl-4">
                <p className={cn('font-semibold', !type.active && 'text-ink-3')}>{type.name} {!type.active && <Badge>Kapalı</Badge>}</p>
                <a className="block truncate font-mono text-xs text-ink-3 hover:text-ink" href={`/${slug}/${type.slug}`} target="_blank">/{slug}/{type.slug}</a>
              </div>
              <div className="flex gap-2">
                <CopyButton value={`${appUrl()}/${slug}/${type.slug}`} />
                <form action={toggleType}>
                  <input type="hidden" name="id" value={type.id} />
                  <Button variant="ghost" size="sm">{type.active ? 'Kapat' : 'Aç'}</Button>
                </form>
              </div>
            </div>
            <details className="border-t border-line">
              <summary className={cn(summary, 'px-5 py-3 text-ink-2 hover:text-ink')}>Ayarları düzenle</summary>
              <div className="px-5 pb-5">{typeForm(type)}</div>
            </details>
          </Card>
        ))}
        <details className="rounded-2xl border border-dashed border-line-strong open:bg-paper">
          <summary className={cn(summary, 'justify-center p-4')}><Plus /> Yeni görüşme türü</summary>
          <div className="border-t border-line p-5">{typeForm()}</div>
        </details>
      </div>

      <SectionTitle count={members.length}>Kişiler</SectionTitle>
      <Card className="divide-y divide-line">
        {members.map((m) => (
          <form action={remove} className="flex items-center gap-4 p-4" key={m.id}>
            <Avatar name={m.name} />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{m.name} {m.role === 'admin' && <Badge solid>Yönetici</Badge>}</p>
              <p className="truncate text-sm text-ink-3">{m.email}</p>
              <p className="text-xs text-ink-3">{!m.google_email ? 'Takvim bağlı değil' : m.broken ? 'Takvim bağlantısı kopuk' : 'Takvim bağlı'}</p>
            </div>
            <input type="hidden" name="userId" value={m.id} />
            <Button variant="ghost" size="sm">Çıkar</Button>
          </form>
        ))}
        <details>
          <summary className={cn(summary, 'p-4 text-ink-2 hover:text-ink')}><UserPlus /> Kişi davet et</summary>
          <form action={invite} className="grid gap-3 px-4 pb-4 sm:grid-cols-2">
            <Field label="Ad soyad"><input className={control} name="name" required maxLength={80} /></Field>
            <Field label="E-posta (takvim için Google hesabı)"><input className={control} name="email" type="email" required /></Field>
            <Field label="Rol">
              <select className={control} name="role">
                <option value="member">Üye</option>
                <option value="admin">Yönetici</option>
              </select>
            </Field>
            <Button className="h-11 self-end">Kişi ekle</Button>
          </form>
        </details>
      </Card>

      <SectionTitle>Şirket sistemine bildirim (webhook)</SectionTitle>
      <Card className="p-5">
        <p className="text-sm text-ink-3">
          Randevu alındığında, ertelendiğinde veya iptal edildiğinde şirketin sistemine imzalı bir bildirim gider.
          Gönderilemezse otomatik yeniden denenir.
        </p>
        {superAdmin ? (
          <form action={saveHook} className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto]">
            <Field label="Alıcı adresi (https)">
              <input className={control} name="url" type="url" maxLength={500} defaultValue={hook.webhook_url} placeholder="https://sirket.com/api/kabumi" />
            </Field>
            <Button className="h-11 self-end">Kaydet</Button>
          </form>
        ) : (
          <p className="mt-3 text-sm font-medium">{hook.webhook_url ? `Bağlı: ${new URL(hook.webhook_url).host}` : 'Bağlı değil. Kurulum için sistem yöneticisine başvurun.'}</p>
        )}
        {superAdmin && hook.webhook_url && (
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-lcd p-4 text-on-screen">
              <div className="min-w-0 flex-1">
                <p className="text-xs uppercase tracking-[0.14em] text-on-screen/70">İmza anahtarı (alıcıda saklayın)</p>
                <p className="truncate font-mono text-sm">{hookSecret}</p>
              </div>
              <span className="text-ink"><CopyButton value={hookSecret} /></span>
            </div>
            <div className="flex flex-wrap gap-2">
              <form action={pingHook}><Button variant="outline" size="sm">Test gönder</Button></form>
              <form action={rotateHook}><Button variant="ghost" size="sm">Yeni anahtar üret</Button></form>
            </div>
          </div>
        )}
        {hookEvents.length > 0 && (
          <ul className="mt-4 divide-y divide-line text-sm">
            {hookEvents.map((e) => {
              const state = e.delivered_at ? 'Gitti' : e.failed_at ? 'Başarısız' : 'Bekliyor';
              return (
                <li className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2" key={e.id}>
                  <span className="w-44 font-mono text-xs">{e.kind}</span>
                  <span className="text-ink-3">#{e.booking_id}</span>
                  <span className="text-ink-3">{new Date(e.created_at).toLocaleString('tr-TR', { timeZone: company.timezone })}</span>
                  <span className="ml-auto flex items-center gap-2">
                    {e.last_error && !e.delivered_at && <span className="max-w-64 truncate text-xs text-ink-3">{e.last_error}</span>}
                    <Badge solid={state === 'Gitti'}>{state}</Badge>
                    {superAdmin && state !== 'Gitti' && (
                      <form action={retryHook}>
                        <input type="hidden" name="eventId" value={e.id} />
                        <Button variant="ghost" size="sm">Tekrar dene</Button>
                      </form>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <SectionTitle count={upcoming.length}>Yaklaşan randevular</SectionTitle>
      {upcoming.length ? (
        <Card className="divide-y divide-line">
          {upcoming.map((b) => (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 p-4" key={b.id}>
              <span className="flex w-40 items-center justify-between gap-2 font-mono text-sm uppercase">
                {new Date(b.starts_at).toLocaleDateString('tr-TR', { day: '2-digit', month: 'short', timeZone: company.timezone })}
                <Lcd value={new Date(b.starts_at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: company.timezone })} />
              </span>
              <span className="flex-1 font-medium">{b.guest_name}</span>
              <span className="text-sm text-ink-3">{b.type_name} · {b.hosts}</span>
            </div>
          ))}
        </Card>
      ) : (
        <Empty title="Yaklaşan randevu yok" />
      )}
    </>
  );
}
