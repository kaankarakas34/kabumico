'use client';

// Sayfanın ana işlemi için saat ekranı butonu. Form gönderir; görünüm globals.css içindeki .metal-screen.
// Basınca "dit" sesi çıkar ve yazı kısa süre (gönderim sürüyorsa sonuna kadar) yeşil yanar.
import { useEffect, useRef, useState } from 'react';
import { beep } from '../lib/beep.ts';
import { Knob } from './Metal.tsx';

export function MainButton({ label, disabled, className = '' }: { label: string; disabled?: boolean; className?: string }) {
  const [lit, setLit] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <div className={`flex justify-center py-1 ${className}`}>
      <button
        type="submit"
        className="metal-screen"
        disabled={disabled}
        data-lit={lit || disabled || undefined}
        onClick={() => {
          beep();
          setLit(true);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => setLit(false), 900);
        }}
      >
        {label}
        <Knob />
      </button>
    </div>
  );
}
