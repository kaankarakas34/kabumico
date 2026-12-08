import { cn } from './ui.tsx';

// Yazı tipinin ızgarası: her nokta 0.1em. İki noktanın her biri 2x2 = 4 noktadan oluşur.
const COLON = [0, 1, 3, 4].flatMap((row) => [0, 1].map((col) => ({ row, col })));

/** "kabumi:co" — iki nokta saat gibi yanıp söner. Ekran okuyucuya gerçek ad (kabumi.co) okunur. */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-block font-logo text-3xl leading-none', className)}>
      <span className="sr-only">kabumi.co</span>
      <span aria-hidden="true">
        kabumi
        {/* Boşluklar eşit görünsün diye: "i"nin sağında zaten 0.1em pay var. */}
        <svg viewBox="0 0 2 5" fill="currentColor" className="mr-[0.2em] ml-[0.1em] inline h-[0.5em] w-[0.2em] align-baseline text-colon motion-safe:animate-colon">
          {COLON.map(({ row, col }) => (
            <circle key={`${row}-${col}`} cx={col + 0.5} cy={row + 0.5} r="0.5" />
          ))}
        </svg>
        co
      </span>
    </span>
  );
}
