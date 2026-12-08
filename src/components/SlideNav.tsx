// Metal çerçeveli, koyu yeşil seçici; seçili bölümün altındaki metal düğme kayar.
// Görünüm globals.css içindeki .seg sınıflarında. Sayfa geçişinde öğe yerinde kaldığı için kayma CSS ile olur.
import Link from 'next/link';

export function SlideNav({ label, items, active }: { label: string; items: { href: string; text: string }[]; active: number }) {
  return (
    <div className="mb-4 max-w-full overflow-x-auto pb-1">
      <nav aria-label={label} className="seg" style={{ ['--n' as string]: items.length, ['--i' as string]: active }}>
        <span aria-hidden="true" className="seg-thumb" />
        {items.map((item, i) => (
          <Link key={item.text} href={item.href} aria-current={i === active ? 'page' : undefined} scroll={false}>
            {item.text}
          </Link>
        ))}
      </nav>
    </div>
  );
}
