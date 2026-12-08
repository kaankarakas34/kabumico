import { redirect } from 'next/navigation';
import { Message } from '../../../components/Message.tsx';
import { Button, Card, control, Field, PageTitle } from '../../../components/ui.tsx';
import { InputError } from '../../../lib/admin.ts';
import { getDb } from '../../../lib/db.ts';
import { MIN_LENGTH, setPassword, verifyPassword } from '../../../lib/password.ts';
import { rateLimited, requireUser, startSession, withMessage } from '../../../lib/server.ts';

export const dynamic = 'force-dynamic';

async function change(form: FormData) {
  'use server';
  const user = await requireUser();
  const db = await getDb();
  let target = withMessage('/panel/hesap', 'tamam', 'Şifreniz değiştirildi. Diğer cihazlardaki oturumlar kapatıldı.');
  try {
    if (await rateLimited('sifre')) throw new InputError('Çok fazla deneme. Biraz sonra tekrar deneyin.');
    const [row] = await db.query('SELECT password_hash FROM users WHERE id = $1', [user.id]);
    const current = String(form.get('current') ?? '');
    if (row.password_hash && !(await verifyPassword(current, row.password_hash as string))) {
      throw new InputError('Mevcut şifre yanlış.');
    }
    const next = String(form.get('next') ?? '');
    if (next !== String(form.get('again') ?? '')) throw new InputError('Yeni şifreler aynı değil.');
    await setPassword(db, user.id, next);
    await startSession(user.id);
  } catch (error) {
    if (!(error instanceof InputError)) throw error;
    target = withMessage('/panel/hesap', 'hata', error.message);
  }
  redirect(target);
}

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ hata?: string; tamam?: string }> }) {
  const user = await requireUser();
  const { hata, tamam } = await searchParams;
  const [row] = await (await getDb()).query('SELECT password_hash FROM users WHERE id = $1', [user.id]);

  return (
    <>
      <Message hata={hata} tamam={tamam} />
      <PageTitle title="Şifrem">{user.email}</PageTitle>
      <Card className="max-w-md p-5">
        <form action={change} className="space-y-4">
          {row.password_hash ? (
            <Field label="Mevcut şifre">
              <input className={control} name="current" type="password" required autoComplete="current-password" />
            </Field>
          ) : (
            <p className="text-sm text-ink-3">Henüz kendi şifreniz yok; aşağıdan belirleyin.</p>
          )}
          <Field label={`Yeni şifre (en az ${MIN_LENGTH} karakter)`}>
            <input className={control} name="next" type="password" required minLength={MIN_LENGTH} maxLength={200} autoComplete="new-password" />
          </Field>
          <Field label="Yeni şifre (tekrar)">
            <input className={control} name="again" type="password" required minLength={MIN_LENGTH} maxLength={200} autoComplete="new-password" />
          </Field>
          <Button>Şifreyi kaydet</Button>
        </form>
      </Card>
    </>
  );
}
