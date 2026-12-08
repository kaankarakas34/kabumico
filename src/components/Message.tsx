import { CircleAlert, CircleCheck } from 'lucide-react';
import { cn } from './ui.tsx';

export function Message({ hata, tamam }: { hata?: string; tamam?: string }) {
  if (!hata && !tamam) return null;
  const Icon = hata ? CircleAlert : CircleCheck;
  return (
    <div
      role={hata ? 'alert' : 'status'}
      className={cn(
        'mb-6 flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium animate-in fade-in slide-in-from-top-1',
        hata ? 'bg-primary text-on-primary' : 'bg-paper shadow-card',
      )}
    >
      <span className={cn('flex size-6 shrink-0 items-center justify-center rounded-full', !hata && 'bg-signal text-lcd')}>
        <Icon className="size-4" />
      </span>
      {hata || tamam}
    </div>
  );
}
