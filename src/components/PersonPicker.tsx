import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Avatar } from './ui.tsx';

type Item = { name: string; href: string };

export function PersonPicker({ company, title, people, extra = [] }: { company: string; title: string; people: Item[]; extra?: Item[] }) {
  const row = (item: Item, avatar: boolean) => (
    <Link
      key={item.href}
      href={item.href}
      className="group flex items-center gap-4 rounded-2xl bg-paper p-4 shadow-card transition-colors duration-150 hover:bg-primary hover:text-on-primary"
    >
      {avatar && <Avatar name={item.name} />}
      <span className="flex-1 font-semibold">{item.name}</span>
      <ArrowRight className="size-5 shrink-0 transition-transform duration-150 group-hover:translate-x-1" />
    </Link>
  );

  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col justify-center px-4 py-12">
      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-3">{company}</p>
      <h1 className="mt-2 mb-6 text-2xl font-semibold tracking-[-0.03em]">{title}</h1>
      <div className="space-y-3">
        {people.map((p) => row(p, true))}
        {extra.map((p) => row(p, false))}
      </div>
    </main>
  );
}
