// Görüşme sonucu: geldi / gelmedi ve not. Geçmiş randevularda ve kontak sayfasında kullanılır.
import { redirect } from 'next/navigation';
import { InputError } from '../lib/admin.ts';
import { ATTENDANCE, setOutcome } from '../lib/crm.ts';
import { getDb } from '../lib/db.ts';
import { requireUser, withMessage } from '../lib/server.ts';
import { Button, cn, control } from './ui.tsx';

async function save(form: FormData) {
  'use server';
  const user = await requireUser();
  const requested = String(form.get('back') ?? '');
  const back = /^\/panel(\/kontaklar\/\d+|\?liste=gecmis)?$/.test(requested) ? requested : '/panel';
  let target = withMessage(back, 'tamam', 'Görüşme sonucu kaydedildi.');
  try {
    // Yetki setOutcome içinde denetlenir.
    await setOutcome(await getDb(), user, Number(form.get('id')), String(form.get('attendance') ?? ''), String(form.get('note') ?? ''));
  } catch (error) {
    if (!(error instanceof InputError)) throw error;
    target = withMessage(back, 'hata', error.message);
  }
  redirect(target);
}

export function Outcome({ id, attendance, note, back }: { id: number; attendance: string | null; note: string; back: string }) {
  return (
    <form action={save} key={`${attendance}-${note}`} className="mt-3 space-y-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="back" value={back} />
      <fieldset className="flex flex-wrap items-center gap-2">
        <legend className="sr-only">Görüşmeye geldi mi?</legend>
        {[['', 'Belirsiz'], ...Object.entries(ATTENDANCE)].map(([value, label]) => (
          <label key={value} className="cursor-pointer">
            <input type="radio" name="attendance" value={value} defaultChecked={(attendance ?? '') === value} className="peer sr-only" />
            <span className="inline-flex h-8 items-center rounded-lg border border-line-strong px-3 text-sm text-ink-2 transition-colors peer-checked:border-lime peer-checked:bg-lime peer-checked:font-medium peer-checked:text-on-lime peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2">
              {label}
            </span>
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <input className={cn(control, 'mt-0 h-9 flex-1 basis-52 text-sm')} name="note" maxLength={2000} defaultValue={note} placeholder="Görüşme notu" aria-label="Görüşme notu" />
        <Button variant="outline" size="sm" className="h-9">Kaydet</Button>
      </div>
    </form>
  );
}
