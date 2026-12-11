'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLayoutEffect, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { Check, Copy, Eye, EyeOff, Moon, Sun } from 'lucide-react';
import { MainButton } from './MainButton.tsx';
import { button, cn, control } from './ui.tsx';

export function NavLink({ href, icon, children }: { href: string; icon: React.ReactNode; children: React.ReactNode }) {
  const active = usePathname() === href;
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex shrink-0 items-center gap-3 rounded-xl py-1 pr-3 pl-1 text-sm font-medium whitespace-nowrap transition-colors',
        active ? 'bg-lime text-on-lime' : 'text-ink-2 hover:bg-wash hover:text-ink',
      )}
    >
      <span aria-hidden="true" className="metal-frame">{icon}</span>
      {children}
    </Link>
  );
}

export function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={button({ variant: 'outline', size: 'sm' })}
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      }}
    >
      {copied ? <Check /> : <Copy />}
      <span aria-live="polite">{copied ? 'Kopyalandı' : 'Linki kopyala'}</span>
    </button>
  );
}

export function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem('theme', next);
  } catch {}
}

export function ThemeToggle() {
  // Geliştirme modunda React <html> özniteliğini silebilir; kayıtlı seçim yeniden uygulanır.
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (root.dataset.theme) return;
    const saved = localStorage.getItem('theme');
    root.dataset.theme = saved ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  }, []);

  return (
    <button
      type="button"
      aria-label="Açık veya koyu tema"
      title="Açık / koyu tema"
      className={cn(button({ variant: 'outline', size: 'icon' }), 'absolute top-2 right-2 z-20 size-9 rounded-full in-data-embed:hidden')}
      onClick={toggleTheme}
    >
      {/* Hangi simgenin görüneceğini CSS belirler; sunucu ile tarayıcı farkı oluşmaz. */}
      <Moon className="dark:hidden" />
      <Sun className="hidden dark:block" />
    </button>
  );
}

export function PasswordInput() {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <div className="relative mt-1.5">
      <input
        id="sifre"
        className={cn(control, 'mt-0 h-12 pr-12')}
        name="password"
        type={visible ? 'text' : 'password'}
        required
        maxLength={200}
        autoComplete="current-password"
      />
      <button
        type="button"
        aria-label={visible ? 'Şifreyi gizle' : 'Şifreyi göster'}
        aria-pressed={visible}
        className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-lg text-ink-3 transition-colors hover:text-ink"
        onClick={() => setVisible(!visible)}
      >
        <Icon className="size-4" />
      </button>
    </div>
  );
}

export function SubmitButton({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const { pending } = useFormStatus();
  return <MainButton label={pending ? pendingLabel : label} disabled={pending} />;
}

/** Başka sitenin içinde açıldıysa (E4N) randevunun alındığını bildirir; o site kendi ekranını yeniler. */
export function Booked() {
  useEffect(() => {
    if (window.self !== window.top) parent.postMessage({ kabumiBooked: true }, '*');
  }, []);
  return null;
}
