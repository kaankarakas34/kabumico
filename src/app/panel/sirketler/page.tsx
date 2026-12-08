import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getDb } from '../../../lib/db.ts';
import { createCompany, InputError } from '../../../lib/admin.ts';
import { MIN_LENGTH, setPassword } from '../../../lib/password.ts';
import { requireSuperAdmin, withMessage } from '../../../lib/server.ts';
import { approveRequest, pendingRequests, rejectRequest } from '../../../lib/signup.ts';
import { Message } from '../../../components/Message.tsx';
import { Avatar, Badge, Button, Card, cn, control, Field, PageTitle, SectionTitle } from '../../../components/ui.tsx';

export const dynamic = 'force-dynamic';

async function create(form: FormData) {
  'use server';
  await requireSuperAdmin();
  let target: string;
  try {
    const company = await createCompany(await getDb(), String(form.get('name') ?? ''));
    target = `/panel/sirket/${company.slug}`;
  } catch (error) {
    if (!(error instanceof InputError)) throw error;
    target = withMessage('/panel/sirketler', 'hata', error.message);
  }
  redirect(target);
}

async function toggle(form: FormData) {
  'use server';
  await requireSuperAdmin();
  await (await getDb()).query('UPDATE companies SET active = NOT active WHERE id = $1', [Number(form.get('id'))]);
  redirect('/panel/sirketler');
}

// Şifreyi yalnızca süper admin atar; şirket yöneticisi başka şirkette de olan bir hesabı ele geçiremesin.
async function assignPassword(form: FormData) {
  'use server';
  await requireSuperAdmin();
  let target = withMessage('/panel/sirketler', 'tamam', 'Şifre kaydedildi. Kişiye güvenli bir yoldan iletin.');
  try {
    await setPassword(await getDb(), Number(form.get('userId')), String(form.get('password') ?? ''));
  } catch (error) {
    if (!(error instanceof InputError)) throw error;
    target = withMessage('/panel/sirketler', 'hata', error.message);
  }
  redirect(target);
}

async function approve(form: FormData) {
  'use server';
  await requireSuperAdmin();
  let target: string;
  try {
    const user = await approveRequest(await getDb(), Number(form.get('requestId')), Number(form.get('companyId')) || undefined);
    target = withMessage('/panel/sirketler', 'tamam', `${user.email} onaylandı.`);
  } catch (error) {
    if (!(error instanceof InputError)) throw error;
    target = withMessage('/panel/sirketler', 'hata', error.message);
  }
  redirect(target);
}

async function reject(form: FormData) {
  'use server';
  await requireSuperAdmin();
  await rejectRequest(await getDb(), Number(form.get('requestId')));
  redirect(withMessage('/panel/sirketler', 'tamam', 'İstek reddedildi.'));
}

export default async function CompaniesPage({ searchParams }: { searchParams: Promise<{ hata?: string; tamam?: string }> }) {
  const admin = await requireSuperAdmin();
  const { hata, tamam } = await searchParams;
  const companies = await (await getDb()).query('SELECT * FROM companies ORDER BY name');

  const requests = await pendingRequests(await getDb());

  // Kendi şifrenizi "Şifrem" sayfasından değiştirirsiniz.
  const users = await (await getDb()).query(
    `SELECT id, name, email, password_hash <> '' AS has_password FROM users WHERE id <> $1 ORDER BY name`,
    [admin.id],
  );

  return (
    <>
      <Message hata={hata} tamam={tamam} />
      <PageTitle title="Şirketler">Yeni şirket hesaplarını yalnızca siz açarsınız.</PageTitle>
      {requests.length > 0 && (
        <section className="mb-8">
          <SectionTitle count={requests.length}>Onay bekleyen hesaplar</SectionTitle>
          <p className="mb-3 text-sm text-ink-3">E-posta adresi doğrulanmaz. Onaylamadan önce isteği o kişinin gönderdiğinden emin olun.</p>
          <Card className="divide-y divide-line">
            {requests.map((r) => (
              <form action={approve} className="flex flex-wrap items-center gap-3 p-4" key={r.id}>
                <div className="min-w-0 flex-1 basis-48">
                  <p className="font-semibold">{r.name} {r.existing && <Badge solid>Kayıtlı kişi</Badge>}</p>
                  <p className="truncate text-sm text-ink-3">{r.email}</p>
                </div>
                <input type="hidden" name="requestId" value={r.id} />
                <select className={cn(control, 'mt-0 w-52')} name="companyId" aria-label={`${r.name} için şirket`} defaultValue="">
                  <option value="">Şirket seçmeden</option>
                  {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <Button size="sm">Onayla</Button>
                <Button variant="outline" size="sm" formAction={reject}>Reddet</Button>
              </form>
            ))}
          </Card>
        </section>
      )}
      <Card className="mb-6 p-5">
        <form action={create} className="flex flex-wrap items-end gap-3">
          <Field label="Yeni şirket adı" className="min-w-56 flex-1">
            <input className={control} name="name" required maxLength={80} />
          </Field>
          <Button className="h-11">Oluştur</Button>
        </form>
      </Card>
      <Card className="divide-y divide-line">
        {companies.map((c) => (
          <form action={toggle} className="flex items-center gap-4 p-4" key={c.id}>
            <Avatar name={c.name} />
            <div className="min-w-0 flex-1">
              <Link href={`/panel/sirket/${c.slug}`} className="font-semibold hover:underline">{c.name}</Link>
              <p className="truncate font-mono text-xs text-ink-3">/{c.slug}</p>
            </div>
            {!c.active && <Badge solid>Pasif</Badge>}
            <input type="hidden" name="id" value={c.id} />
            <Button variant="ghost" size="sm">{c.active ? 'Pasife al' : 'Etkinleştir'}</Button>
          </form>
        ))}
      </Card>

      <SectionTitle count={users.length}>Kullanıcı şifreleri</SectionTitle>
      <Card className="divide-y divide-line">
        {users.map((u) => (
          <form action={assignPassword} className="flex flex-wrap items-center gap-3 p-4" key={u.id}>
            <div className="min-w-0 flex-1 basis-48">
              <p className="font-semibold">{u.name} {!u.has_password && <Badge solid>Şifre yok</Badge>}</p>
              <p className="truncate text-sm text-ink-3">{u.email}</p>
            </div>
            <input type="hidden" name="userId" value={u.id} />
            <input className={cn(control, 'mt-0 w-52')} name="password" type="password" required minLength={MIN_LENGTH} maxLength={200} autoComplete="new-password" placeholder="Yeni şifre" aria-label={`${u.name} için yeni şifre`} />
            <Button variant="outline" size="sm">{u.has_password ? 'Şifreyi sıfırla' : 'Şifre ver'}</Button>
          </form>
        ))}
        {!users.length && <p className="p-4 text-sm text-ink-3">Şirket sayfalarından kişi ekleyince burada görünür.</p>}
      </Card>
    </>
  );
}
