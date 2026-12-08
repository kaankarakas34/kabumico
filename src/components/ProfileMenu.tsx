'use client';

// Sol alttaki profil: tıklanınca ışıklı saat ekranı menüsü açılır. Dışarı tıklayınca ve Esc ile kapanır.
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Clock, KeyRound, LogOut, SunMoon } from 'lucide-react';
import { toggleTheme } from './client.tsx';

export function ProfileMenu({ name, email, logout }: { name: string; email: string; logout: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const initials = name.split(/\s+/).slice(0, 2).map((p) => p.charAt(0).toLocaleUpperCase('tr')).join('');

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      toggle.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  return (
    <div ref={root} className="relative mt-auto p-3">
      {open && (
        // Telefonda profil üst bölümde olduğu için menü aşağı, geniş ekranda yukarı açılır.
        <ul id="profil-menu" className="profile-menu top-full lg:top-auto lg:bottom-full">
          <li><Link href="/panel/hesap" onClick={() => setOpen(false)}><KeyRound /> Şifrem</Link></li>
          <li><Link href="/panel/musaitlik" onClick={() => setOpen(false)}><Clock /> Çalışma saatlerim</Link></li>
          <li><button type="button" onClick={toggleTheme}><SunMoon /> Açık / koyu tema</button></li>
          <li>
            <form action={logout}>
              <button><LogOut /> Çıkış yap</button>
            </form>
          </li>
        </ul>
      )}
      <button
        ref={toggle}
        type="button"
        className="profile-toggle"
        aria-expanded={open}
        aria-controls="profil-menu"
        aria-label={`Hesap menüsü: ${name}`}
        onClick={() => setOpen(!open)}
      >
        <span aria-hidden="true" className="crm-avatar rounded-full!">{initials}</span>
        <span className="min-w-0 flex-1 text-left">
          <span className="block truncate text-[13px] font-semibold text-[#eef5ea]">{name}</span>
          <span className="block truncate text-[11px]">{email}</span>
        </span>
        <span aria-hidden="true" className="chevron">▲</span>
      </button>
    </div>
  );
}
