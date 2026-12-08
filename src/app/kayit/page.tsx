import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getDb } from '../../lib/db.ts';
import { InputError } from '../../lib/admin.ts';
import { MIN_LENGTH } from '../../lib/password.ts';
import { requestAccount } from '../../lib/signup.ts';
import { googleConfigured } from '../../lib/google.ts';
import { currentUser, rateLimited, withMessage } from '../../lib/server.ts';
import { Message } from '../../components/Message.tsx';
import { SubmitButton } from '../../components/client.tsx';
import { button, Card, cn, control, Field } from '../../components/ui.tsx';
import { Logo } from '../../components/Logo.tsx';

export const dynamic = 'force-dynamic';

async function signup(form: FormData) {
  'use server';
  let target = withMessage('/kayit', 'tamam', 'İsteğiniz alındı. Yönetici onaylayınca giriş yapabilirsiniz.');
  try {
    if (await rateLimited('kayit', 5)) throw new InputError('Çok fazla deneme. Biraz sonra tekrar deneyin.');
    const text = (key: string) => String(form.get(key) ?? '');
    await requestAccount(await getDb(), text('name'), text('email'), text('password'));
  } catch (error) {
    if (!(error instanceof InputError)) throw error;
    target = withMessage('/kayit', 'hata', error.message);
  }
  redirect(target);
}

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ hata?: string; tamam?: string }> }) {
  if (await currentUser()) redirect('/panel');
  const { hata, tamam } = await searchParams;

  return (
    <main className="flex min-h-svh items-center justify-center px-4 py-14">
      <Card className="w-full max-w-md px-6 py-10 sm:px-10">
        <p className="mb-8"><Logo className="text-3xl" /></p>
        <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.03em]">Hesap isteği</h1>
        <p className="mt-1.5 mb-8 text-ink-2">Yalnızca ekibimiz içindir. Hesabınız yönetici onayından sonra açılır.</p>
        <Message hata={hata} tamam={tamam} />
        {!tamam && googleConfigured() && (
          <>
            <a className={`${button({ variant: 'outline', size: 'lg' })} w-full`} href="/api/google/start?amac=login">
              Google ile hesap isteği gönder
            </a>
            <p className="my-5 text-center text-sm text-ink-3">veya e-posta ile</p>
          </>
        )}
        {!tamam && (
          <form action={signup} className="space-y-5">
            <Field label="Ad soyad">
              <input className={cn(control, 'h-12')} name="name" required maxLength={80} autoComplete="name" />
            </Field>
            <Field label="E-posta">
              <input className={cn(control, 'h-12')} name="email" type="email" required maxLength={200} autoComplete="username" placeholder="ad@sirket.com" />
            </Field>
            <Field label={`Şifre (en az ${MIN_LENGTH} karakter)`}>
              <input className={cn(control, 'h-12')} name="password" type="password" required minLength={MIN_LENGTH} maxLength={200} autoComplete="new-password" />
            </Field>
            <SubmitButton label="İstek gönder" pendingLabel="Gönderiliyor" />
          </form>
        )}
        <p className="mt-8 border-t border-line pt-5 text-sm text-ink-3">
          Hesabınız var mı? <Link href="/giris" className="font-semibold text-ink underline">Giriş yapın</Link>
        </p>
      </Card>
    </main>
  );
}
