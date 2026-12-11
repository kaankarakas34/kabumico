'use client';

// İmza öğesi: soldaki siyah "bilet". Ziyaretçi seçtikçe tarih ve saat biletin üzerine basılır.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Globe } from 'lucide-react';
import { button, cn, control, Field } from './ui.tsx';
import { Digits } from './Digits.tsx';
import { Knob, SidePusher, TopPusher } from './Metal.tsx';
import { MainButton } from './MainButton.tsx';
import { toggleTheme } from './client.tsx';

export type Choice = { id: number; name: string; duration: number; detail: string; slots: number[] };

type Props = {
  choices: Choice[];
  action: (form: FormData) => void | Promise<void>;
  askGuest: boolean;
  submitLabel: string;
  ticket: React.ReactNode;
  notice?: React.ReactNode;
  questions?: { label: string; required: boolean }[];
  privacyHref?: string;
  consentHref?: string;
  /** WhatsApp açık rıza metni. Verilirse (gönderim ayarlıysa) izin kutusu gösterilir. */
  whatsappHref?: string;
};

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const time = (ms: number) => new Date(ms).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
const dayName = (ms: number) => new Date(ms).toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });

export function SlotPicker({ choices, action, askGuest, submitLabel, ticket, notice, questions = [], privacyHref, consentHref, whatsappHref }: Props) {
  // Saatler ziyaretçinin saat diliminde gösterildiği için yalnızca tarayıcıda çizilir.
  const [ready, setReady] = useState(false);
  // Tüm sürelerin saatleri tek takvimde birleşir.
  const slots = useMemo(() => [...new Set(choices.flatMap((c) => c.slots))].sort((a, b) => a - b), [choices]);
  const [month, setMonth] = useState(() => new Date(slots[0] ?? 0));
  const [day, setDay] = useState<string | null>(null);
  const [start, setStart] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  // Başka bir sistemden (E4N) gelen ziyaretçinin adı ve e-postası adresin # kısmından okunur.
  const [known, setKnown] = useState({ name: '', lastName: '', email: '' });

  useEffect(() => {
    const given = new URLSearchParams(window.location.hash.slice(1));
    const words = (given.get('ad') ?? '').trim().split(/\s+/);
    const lastName = words.length > 1 ? words.pop()! : '';
    setKnown({ name: words.join(' '), lastName, email: given.get('eposta') ?? '' });
  }, []);

  // Gömülü görünümde dış sayfa uzundur; saat seçilince form görünür yere getirilir.
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (start !== null && document.documentElement.hasAttribute('data-embed')) panel.current?.scrollIntoView({ block: 'nearest' });
  }, [start]);

  const byDay = useMemo(() => {
    const map = new Map<string, number[]>();
    for (const slot of slots) {
      const key = dayKey(new Date(slot));
      map.set(key, [...(map.get(key) ?? []), slot]);
    }
    return map;
  }, [slots]);

  useEffect(() => {
    setReady(true);
    // İlk uygun gün açık gelir; boş bir sütunla karşılaşılmaz.
    if (slots.length) setDay(dayKey(new Date(slots[0])));
  }, [slots]);

  const fitting = start === null ? [] : choices.filter((c) => c.slots.includes(start));
  // O saate tek seçenek sığıyorsa sorulmaz.
  const choice = fitting.length === 1 ? fitting[0] : fitting.find((c) => c.id === picked);
  const clear = () => {
    setStart(null);
    setPicked(null);
  };

  // Saat kasasındaki NEXT düğmesi: sıradaki boş saati seçer, sona gelince başa döner.
  const nextSlot = () => {
    if (!slots.length) return;
    const slot = slots[(start === null ? 0 : slots.indexOf(start) + 1) % slots.length];
    setStart(slot);
    setDay(dayKey(new Date(slot)));
    setMonth(new Date(slot));
  };

  // Süre tuşları: seçilen basılı kalır ve ışığı yanar.
  const durations = (
    <div className="grid gap-3">
      {fitting.map((c) => {
        const on = choice?.id === c.id;
        return (
          <button
            key={c.id}
            type="button"
            aria-pressed={on}
            onClick={() => setPicked(c.id)}
            className="flex w-full items-center gap-4 rounded-2xl border border-line-strong bg-lcd p-4 text-left text-signal transition-colors hover:border-signal"
          >
            <Knob />
            <span className="w-12 shrink-0 text-center">
              <Digits value={String(c.duration)} className="h-7" />
              <span className="mt-1 block text-[11px] font-semibold uppercase opacity-70">dk</span>
            </span>
            <span className="min-w-0 text-on-screen">
              <span className="block font-semibold">{c.name}</span>
              <span className="text-sm opacity-70">{c.detail}</span>
            </span>
            <span aria-hidden="true" className={cn('ml-auto size-2 shrink-0 rounded-full bg-signal', !on && 'opacity-15')} />
          </button>
        );
      })}
    </div>
  );

  const zone = ready ? Intl.DateTimeFormat().resolvedOptions().timeZone : '';
  const chosen = start ?? (day ? byDay.get(day)?.[0] : undefined);

  const year = month.getFullYear();
  const m = month.getMonth();
  const offset = (new Date(year, m, 1).getDay() + 6) % 7; // hafta pazartesi başlar
  const count = new Date(year, m + 1, 0).getDate();
  const index = (d: Date) => d.getFullYear() * 12 + d.getMonth();
  const canBack = slots.length > 0 && index(month) > index(new Date(slots[0]));
  const canNext = slots.length > 0 && index(month) < index(new Date(slots[slots.length - 1]));

  return (
    <div className="grid overflow-hidden rounded-3xl bg-paper shadow-card in-data-embed:rounded-xl in-data-embed:shadow-none md:grid-cols-[300px_minmax(0,1fr)]">
      <aside className={`flex flex-col gap-8 bg-lcd p-7 text-on-screen max-md:in-data-embed:order-last md:p-6 ${askGuest && choice ? 'justify-start' : 'justify-between'}`}>
        <div>{ticket}</div>
        {/* Saat kasası: üstte LIGHT ve NEXT düğmeleri, içeride tarih, yeşil çizgi ve büyük saat. */}
        <div className="mx-auto w-full max-w-sm">
        <div className="flex justify-between px-8">
          <button type="button" className="metal-top" aria-label="Işık: açık veya koyu tema" onClick={toggleTheme}>
            <TopPusher />
          </button>
          <button type="button" className="metal-top" aria-label="Sıradaki boş saat" disabled={!ready || !slots.length} onClick={nextSlot}>
            <TopPusher />
          </button>
        </div>
        <div className="metal-case">
        <div className="metal-bezel">
        <div aria-hidden="true" className="flex justify-between px-2 pb-1.5 text-[10px] font-semibold tracking-[0.16em]">
          <span>— LIGHT</span>
          <span>NEXT —</span>
        </div>
        <div data-theme="dark" className="rounded-xl bg-paper p-3 text-ink" aria-live="polite">
          <p className="flex min-h-5 items-baseline justify-between gap-3 font-mono text-sm font-medium uppercase tracking-wider text-signal">
            {ready && chosen && (
              <>
                <span>{new Date(chosen).toLocaleDateString('tr-TR', { weekday: 'long' }).toLocaleUpperCase('tr')}</span>
                <span className="flex items-baseline gap-2">
                  {new Date(chosen).toLocaleDateString('tr-TR', { month: 'short' }).toLocaleUpperCase('tr')}
                  <Digits value={String(new Date(chosen).getDate()).padStart(2, '0')} className="h-4" />
                </span>
              </>
            )}
          </p>
          <div className="mt-2 border-t border-signal/50 pt-4 text-center text-signal">
            <Digits value={ready && start ? time(start) : '--:--'} ghost className="h-14" />
          </div>
          {choices.length > 1 && choice && (
            <p className="mt-3 text-center text-sm font-medium">{choice.name} · {choice.duration} dk</p>
          )}
          {ready && (
            <p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-on-screen/70">
              <Globe className="size-3.5" /> {zone}
            </p>
          )}
        </div>
        </div>
        </div>
        </div>
      </aside>

      <section ref={panel} className="min-h-[460px] p-5 sm:p-8">
        {notice}
        {!slots.length ? (
          <div className="flex h-full min-h-80 flex-col items-center justify-center text-center">
            <p className="font-medium">Şu anda uygun saat yok</p>
            <p className="mt-1 text-sm text-ink-3">Daha sonra tekrar bakabilirsiniz.</p>
          </div>
        ) : !ready ? (
          <div className="h-80 animate-pulse rounded-xl bg-wash" aria-label="Saatler yükleniyor" />
        ) : start !== null && !choice ? (
          <div className="mx-auto max-w-md animate-in fade-in slide-in-from-right-2">
            <button type="button" className={button({ variant: 'ghost', size: 'sm' })} onClick={clear}>
              <ArrowLeft /> Saati değiştir
            </button>
            <h2 className="mt-4 mb-4 text-xl font-semibold tracking-[-0.02em]">Ne kadar sürsün?</h2>
            {durations}
          </div>
        ) : start !== null && choice ? (
          <form action={action} onSubmit={() => setPending(true)} className="mx-auto max-w-md space-y-4 animate-in fade-in slide-in-from-right-2">
            <button type="button" className={button({ variant: 'ghost', size: 'sm' })} onClick={clear}>
              <ArrowLeft /> Saati değiştir
            </button>
            <h2 className="text-xl font-semibold tracking-[-0.02em]">{askGuest ? 'Bilgileriniz' : 'Yeni saati onaylayın'}</h2>
            <input type="hidden" name="start" value={start} />
            <input type="hidden" name="type" value={choice.id} />
            {fitting.length > 1 && durations}
            {askGuest && (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Ad">
                    <input className={control} name="name" required maxLength={80} autoComplete="given-name" defaultValue={known.name} />
                  </Field>
                  <Field label="Soyad">
                    <input className={control} name="lastName" required maxLength={80} autoComplete="family-name" defaultValue={known.lastName} />
                  </Field>
                </div>
                <Field label="E-posta">
                  <input className={control} name="email" type="email" required maxLength={200} autoComplete="email"
                    defaultValue={known.email} readOnly={Boolean(known.email)} />
                </Field>
                <Field label="Telefon">
                  <input className={control} name="phone" type="tel" required maxLength={40} autoComplete="tel" />
                </Field>
                <Field label="Şirket / kurum (isteğe bağlı)">
                  <input className={control} name="organization" maxLength={120} autoComplete="organization" />
                </Field>
                {questions.map((q, i) => (
                  <Field key={i} label={q.required ? q.label : `${q.label} (isteğe bağlı)`}>
                    <input className={control} name={`q${i}`} required={q.required} maxLength={500} />
                  </Field>
                ))}
                <Field label="Not (isteğe bağlı)">
                  <textarea className={cn(control, 'h-24 py-2.5')} name="note" maxLength={1000} />
                </Field>
                <label className="flex items-start gap-2.5 text-sm text-ink-2">
                  <input type="checkbox" name="kvkk" required className="mt-0.5 size-4 shrink-0 accent-primary" />
                  <span>
                    <a className="font-medium text-ink underline underline-offset-2" href={privacyHref} target="_blank">
                      Aydınlatma metnini
                    </a>{' '}
                    okudum.
                  </span>
                </label>
                {whatsappHref && (
                  <label className="flex items-start gap-2.5 text-sm text-ink-2">
                    <input type="checkbox" name="whatsapp" className="mt-0.5 size-4 shrink-0 accent-primary" />
                    <span>
                      Randevumu ve hatırlatmaları WhatsApp’tan bana bildir; reklam gönderilmez. Numaramın bu amaçla kullanılmasına{' '}
                      <a className="font-medium text-ink underline underline-offset-2" href={whatsappHref} target="_blank">
                        açık rıza
                      </a>{' '}
                      veriyorum (isteğe bağlı).
                    </span>
                  </label>
                )}
                <label className="flex items-start gap-2.5 text-sm text-ink-2">
                  <input type="checkbox" name="riza" className="mt-0.5 size-4 shrink-0 accent-primary" />
                  <span>
                    Duyuru ve tanıtım iletileri için{' '}
                    <a className="font-medium text-ink underline underline-offset-2" href={consentHref} target="_blank">
                      açık rıza
                    </a>{' '}
                    veriyorum (isteğe bağlı).
                  </span>
                </label>
                <input className="absolute -left-[9999px]" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" />
              </>
            )}
            <MainButton label={pending ? 'Gönderiliyor...' : submitLabel} disabled={pending} />
          </form>
        ) : (
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_150px]">
            <div>
              <div className="mb-4 flex items-center justify-center">
                <button type="button" className="metal-side metal-left" aria-label="Önceki ay" disabled={!canBack} onClick={() => setMonth(new Date(year, m - 1, 1))}>
                  <SidePusher side="left" />
                </button>
                <div className="metal-case min-w-0 flex-1 rounded-2xl! p-1.5!">
                  <h2 className="rounded-[10px] bg-lcd py-2 text-center text-base font-bold tracking-[0.04em] text-signal">
                    {month.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' }).toLocaleUpperCase('tr')}
                  </h2>
                </div>
                <button type="button" className="metal-side metal-right" aria-label="Sonraki ay" disabled={!canNext} onClick={() => setMonth(new Date(year, m + 1, 1))}>
                  <SidePusher side="right" />
                </button>
              </div>
              <div className="grid grid-cols-7 justify-items-center gap-y-1">
                {['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'].map((name) => (
                  <span key={name} className="pb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-3">{name}</span>
                ))}
                {Array.from({ length: offset }, (_, i) => <span key={`bos-${i}`} />)}
                {Array.from({ length: count }, (_, i) => {
                  const key = dayKey(new Date(year, m, i + 1));
                  const open = byDay.has(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={!open}
                      aria-pressed={day === key}
                      onClick={() => setDay(key)}
                      className={cn(
                        'aspect-square w-full max-w-11 rounded-full text-sm tabular-nums transition-colors duration-150',
                        day === key ? 'bg-signal font-bold text-lcd' : open ? 'bg-wash font-semibold hover:bg-ink/12' : 'text-ink/25',
                      )}
                    >
                      {i + 1}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="mb-3 text-sm font-medium first-letter:uppercase">
                {day && byDay.has(day) ? dayName(byDay.get(day)![0]) : 'Bir gün seçin'}
              </p>
              <div key={day} className="grid max-h-[330px] grid-cols-3 gap-2 overflow-y-auto p-0.5 animate-in fade-in lg:grid-cols-1">
                {(day ? byDay.get(day) ?? [] : []).map((slot) => (
                  <button
                    key={slot}
                    type="button"
                    className="flex h-11 shrink-0 items-center justify-center rounded-lg border border-line-strong transition-colors hover:border-lcd hover:bg-lcd hover:text-signal"
                    onClick={() => setStart(slot)}
                  >
                    <Digits value={time(slot)} className="h-[18px]" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
