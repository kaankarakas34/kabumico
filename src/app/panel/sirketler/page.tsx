import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getDb } from '../../../lib/db.ts';
import { createCompany, InputError } from '../../../lib/admin.ts';
import { requireSuperAdmin, withMessage } from '../../../lib/server.ts';
import { Message } from '../../../components/Message.tsx';
import { Avatar, Badge, Button, Card, control, Field, PageTitle } from '../../../components/ui.tsx';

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

export default async function CompaniesPage({ searchParams }: { searchParams: Promise<{ hata?: string; tamam?: string }> }) {
  await requireSuperAdmin();
  const { hata, tamam } = await searchParams;
  const companies = await (await getDb()).query('SELECT * FROM companies ORDER BY name');


  return (
    <>
      <Message hata={hata} tamam={tamam} />
      <PageTitle title="Şirketler">Yeni şirket hesaplarını yalnızca siz açarsınız.</PageTitle>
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

    </>
  );
}
