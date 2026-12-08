import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getDb } from '../../lib/db.ts';
import { InputError } from '../../lib/admin.ts';
import { checkLogin } from '../../lib/password.ts';
import { googleConfigured } from '../../lib/google.ts';
import { currentUser, rateLimited, startSession, withMessage } from '../../lib/server.ts';
import { Digits } from '../../components/Digits.tsx';
import { Message } from '../../components/Message.tsx';
import { PasswordInput, SubmitButton } from '../../components/client.tsx';
import { button, cn, control, Field } from '../../components/ui.tsx';
import { Logo } from '../../components/Logo.tsx';

export const dynamic = 'force-dynamic';

async function login(form: FormData) {
  'use server';
  let target = '/panel';
  try {
    if (await rateLimited('giris', 20)) throw new InputError('Çok fazla deneme. Biraz sonra tekrar deneyin.');
    const user = await checkLogin(await getDb(), String(form.get('email') ?? ''), String(form.get('password') ?? ''));
    if (user) await startSession(user.id);
    else target = withMessage('/giris', 'hata', 'E-posta veya şifre yanlış.');
  } catch (error) {
    if (!(error instanceof InputError)) throw error;
    target = withMessage('/giris', 'hata', error.message);
  }
  redirect(target);
}

// Süsleme amaçlı örnek gün akışı; gerçek veri değildir.
const DAY = [
  { time: '09:00', title: '30 dakikalık görüşme' },
  { time: '10:30' },
  { time: '11:00', title: '1 saatlik toplantı' },
  { time: '14:00' },
  { time: '15:30', title: '30 dakikalık görüşme' },
];

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ hata?: string }> }) {
  if (await currentUser()) redirect('/panel');
  const { hata } = await searchParams;

  return (
    <main className="flex min-h-svh items-center justify-center px-4 py-14">
      <div className="grid w-full max-w-md overflow-hidden rounded-3xl bg-paper shadow-card animate-in fade-in slide-in-from-bottom-2 duration-300 lg:max-w-4xl lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <aside aria-hidden="true" className="hidden flex-col justify-between gap-10 bg-lcd p-10 text-on-screen lg:flex">
          <p data-theme="dark" className="self-start rounded-xl bg-paper px-4 py-3 text-ink"><Logo className="text-3xl" /></p>
          <ol className="space-y-2">
            {DAY.map((slot) => (
              <li
                key={slot.time}
                data-theme={slot.title ? 'dark' : undefined}
                className={
                  slot.title
                    ? 'flex items-center gap-4 rounded-xl bg-paper px-4 py-3.5 text-ink [&>span:first-child]:text-signal'
                    : 'flex items-center gap-4 rounded-xl border border-dashed border-on-screen/20 px-4 py-3.5 text-on-screen/60'
                }
              >
                <span className="flex w-14"><Digits value={slot.time} className="h-4" /></span>
                <span className="text-sm font-medium">{slot.title ?? 'Boş'}</span>
              </li>
            ))}
          </ol>
          <p className="max-w-64 text-xl font-medium leading-snug tracking-[-0.02em] text-on-screen/75">
            Linki gönderin, uygun saati karşı taraf seçsin.
          </p>
        </aside>

        <section className="flex flex-col justify-center px-6 py-10 sm:px-12 lg:py-16">
          <p className="mb-8 lg:hidden"><Logo className="text-3xl" /></p>
          <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.03em]">Tekrar hoş geldiniz</h1>
          <p className="mt-1.5 mb-8 text-ink-2">Ekip hesabınızla giriş yapın.</p>
          <Message hata={hata} />
          <form action={login} className="space-y-5">
            <Field label="E-posta">
              <input className={cn(control, 'h-12')} name="email" type="email" required autoFocus autoComplete="username" placeholder="ad@sirket.com" />
            </Field>
            <div>
              <label htmlFor="sifre" className="text-[13px] font-medium text-ink-2">Şifre</label>
              <PasswordInput />
            </div>
            <SubmitButton label="Giriş yap" pendingLabel="Giriş yapılıyor" />
          </form>
          {googleConfigured() && (
            <a className={`${button({ variant: 'outline', size: 'lg' })} mt-3 w-full`} href="/api/google/start?amac=login">
              Google ile devam et
            </a>
          )}
          <p className="mt-8 border-t border-line pt-5 text-sm text-ink-3">
            Hesabınız yok mu? <Link href="/kayit" className="font-semibold text-ink underline">Hesap isteği gönderin</Link>. Şifrenizi unuttuysanız sistem yöneticisinden yenisini isteyin.
          </p>
        </section>
      </div>
    </main>
  );
}
