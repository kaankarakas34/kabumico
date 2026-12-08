// Dijital saat rakamları (7 parçalı gösterge). Yazı tipi indirmeden SVG ile çizilir.
import { cn } from './ui.tsx';

// 10 x 18'lik kutuda parçalar.
const SHAPES = {
  a: '1.2,0 8.8,0 6.3,2.5 3.7,2.5',
  b: '10,1.2 10,8.4 9,8.9 7.5,7.9 7.5,3.7',
  c: '10,9.6 10,16.8 7.5,14.3 7.5,10.1 9,9.1',
  d: '8.8,18 1.2,18 3.7,15.5 6.3,15.5',
  e: '0,16.8 0,9.6 1,9.1 2.5,10.1 2.5,14.3',
  f: '0,8.4 0,1.2 2.5,3.7 2.5,7.9 1,8.9',
  g: '1.4,9 3.1,7.7 6.9,7.7 8.6,9 6.9,10.3 3.1,10.3',
};
type Segment = keyof typeof SHAPES;

const ON: Record<string, string> = {
  '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc',
  '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcfgd', '-': 'g',
};

/** value: rakam, ":" ve "-". Yükseklik className ile verilir; renk metin renginden gelir. */
export function Digits({ value, ghost, className }: { value: string; ghost?: boolean; className?: string }) {
  let x = 0;
  const glyphs = [...value].map((char, i) => {
    const at = x;
    if (char === ':') {
      x += 5;
      return (
        <g key={i} transform={`translate(${at} 0)`}>
          <rect x="0.2" y="4.2" width="2.8" height="2.8" />
          <rect x="0.2" y="11" width="2.8" height="2.8" />
        </g>
      );
    }
    x += 12.5;
    const on = ON[char] ?? '';
    return (
      <g key={i} transform={`translate(${at} 0)`}>
        {(Object.keys(SHAPES) as Segment[]).map((segment) =>
          on.includes(segment) ? (
            <polygon key={segment} points={SHAPES[segment]} />
          ) : ghost ? (
            <polygon key={segment} points={SHAPES[segment]} opacity="0.09" />
          ) : null,
        )}
      </g>
    );
  });
  const width = x - 2.5 + 2; // son boşluk çıkar, eğim payı ekle

  return (
    <span className={cn('inline-flex h-4 shrink-0 align-[-0.15em]', className)}>
      {/* Ekran okuyucu ve kopyalama için gerçek metin */}
      <span className="sr-only">{value}</span>
      <svg aria-hidden="true" viewBox={`0 0 ${width} 18`} className="h-full w-auto" fill="currentColor">
        <g transform="translate(2 0) skewX(-6)">{glyphs}</g>
      </svg>
    </span>
  );
}

/** Saat ekranı: siyah zemin üzerinde yeşil rakam. Her iki temada aynıdır. */
export function Lcd({ value, className, digits }: { value: string; className?: string; digits?: string }) {
  return (
    <span className={cn('inline-flex items-center justify-center rounded-md bg-lcd px-2 py-1.5 text-signal', className)}>
      <Digits value={value} className={cn('h-3.5', digits)} />
    </span>
  );
}
