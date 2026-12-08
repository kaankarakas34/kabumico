// Kişinin ana sayfasındaki "bugün" alanı: bugünkü görüşmeler ve kişisel yapılacaklar.
import { DateTime } from 'luxon';
import { revalidatePath } from 'next/cache';
import { Check, Plus, Video, X } from 'lucide-react';
import type { User } from '../lib/admin.ts';
import { getDb } from '../lib/db.ts';
import { requireUser } from '../lib/server.ts';
import { addTodo, listTodos, removeTodo, toggleTodo } from '../lib/todos.ts';
import { Digits } from './Digits.tsx';
import { Button, button, Card, cn, control } from './ui.tsx';

// Her işlem oturumdaki kullanıcıyla sınırlıdır; formdan gelen kimliğe güvenilmez.
async function add(form: FormData) {
  'use server';
  const user = await requireUser();
  const today = DateTime.now().setZone(user.timezone).toISODate()!;
  await addTodo(await getDb(), user.id, String(form.get('title') ?? ''), String(form.get('day') ?? ''), today);
  revalidatePath('/panel');
}

async function toggle(form: FormData) {
  'use server';
  const user = await requireUser();
  await toggleTodo(await getDb(), user.id, Number(form.get('id')));
  revalidatePath('/panel');
}

async function remove(form: FormData) {
  'use server';
  const user = await requireUser();
  await removeTodo(await getDb(), user.id, Number(form.get('id')));
  revalidatePath('/panel');
}

export async function Today({ user }: { user: User }) {
  const db = await getDb();
  const now = DateTime.now().setZone(user.timezone).setLocale('tr');
  const today = now.toISODate()!;
  const [meetings, todos] = await Promise.all([
    db.query<{ id: number; starts_at: Date; ends_at: Date; guest_name: string; company_name: string; meet_url: string | null }>(
      `SELECT b.id, b.starts_at, b.ends_at, b.guest_name, b.meet_url, c.name AS company_name FROM bookings b
         JOIN booking_hosts h ON h.booking_id = b.id AND h.user_id = $1
         JOIN companies c ON c.id = b.company_id
        WHERE b.status = 'confirmed' AND b.starts_at >= $2 AND b.starts_at < $3 ORDER BY b.starts_at`,
      [user.id, now.startOf('day').toJSDate(), now.startOf('day').plus({ days: 1 }).toJSDate()],
    ),
    listTodos(db, user.id, today, user.timezone),
  ]);
  const clock = (value: Date) => DateTime.fromJSDate(new Date(value), { zone: user.timezone }).toFormat('HH:mm');
  const open = todos.filter((t) => !t.done).length;

  return (
    <section aria-label="Bugün" className="mb-10 grid gap-4 lg:grid-cols-2">
      <div className="heat flex min-w-0 flex-col gap-2 p-4! text-sm!">
        <h2 className="flex items-baseline justify-between gap-3 font-semibold text-lime">
          <span className="uppercase tracking-[0.1em]">{now.toFormat('cccc, d LLLL')}</span>
          <span className="text-xs">{meetings.length} görüşme</span>
        </h2>
        {meetings.length ? (
          <ul className="grid gap-2">
            {meetings.map((m) => {
              const over = new Date(m.ends_at).getTime() <= Date.now();
              return (
                <li key={m.id} className={cn('flex items-center gap-4 rounded-xl bg-white/5 px-3 py-2.5', over && 'opacity-50')}>
                  <Digits value={clock(m.starts_at)} className="h-5 shrink-0 text-lime" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-[#eef5ea]">{m.guest_name}</p>
                    <p className="truncate text-xs">{m.company_name} · {clock(m.starts_at)}–{clock(m.ends_at)}</p>
                  </div>
                  {m.meet_url && !over && (
                    <a className="inline-flex items-center gap-1 text-xs font-semibold text-lime hover:underline" href={m.meet_url}><Video className="size-3.5" /> Meet</a>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="py-6 text-center">Bugün görüşmeniz yok.</p>
        )}
      </div>

      <Card className="flex min-w-0 flex-col p-4">
        <h2 className="flex items-baseline justify-between gap-3 font-semibold">
          Yapılacaklar <span className="text-xs font-medium text-ink-3">{open} açık</span>
        </h2>
        <ul className="mt-2 grid gap-1">
          {todos.map((t) => (
            <li key={t.id} className="flex items-center gap-2">
              <form action={toggle}>
                <input type="hidden" name="id" value={t.id} />
                <button className="metal-check" aria-pressed={t.done} aria-label={t.done ? `${t.title}: yapılmadı olarak işaretle` : `${t.title}: tamamla`}>
                  {t.done && <Check />}
                </button>
              </form>
              <span className={cn('min-w-0 flex-1 text-sm break-words', t.done && 'text-ink-3 line-through')}>{t.title}</span>
              {t.day !== today && !t.done && (
                <span className={cn('shrink-0 text-xs', t.day < today ? 'font-semibold text-ink' : 'text-ink-3')}>
                  {t.day < today ? 'Gecikti · ' : ''}{DateTime.fromISO(t.day).setLocale('tr').toFormat('d LLL')}
                </span>
              )}
              <form action={remove}>
                <input type="hidden" name="id" value={t.id} />
                <button className={cn(button({ variant: 'ghost' }), 'size-7 p-0 text-ink-3')} aria-label={`${t.title}: sil`}><X /></button>
              </form>
            </li>
          ))}
          {!todos.length && <li className="py-3 text-center text-sm text-ink-3">Liste boş. Aşağıdan ekleyin.</li>}
        </ul>
        <form action={add} className="mt-auto flex flex-wrap gap-2 pt-3">
          <input className={cn(control, 'mt-0 h-10 min-w-40 flex-1 text-sm')} name="title" required maxLength={200} placeholder="Yeni iş" aria-label="Yeni iş" />
          <input className={cn(control, 'mt-0 h-10 w-auto text-sm')} type="date" name="day" defaultValue={today} aria-label="Gün" />
          <Button><Plus /> Ekle</Button>
        </form>
      </Card>
    </section>
  );
}
