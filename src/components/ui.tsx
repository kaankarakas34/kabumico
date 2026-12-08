import { cva, type VariantProps } from 'class-variance-authority';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

export const button = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-medium transition-[background-color,border-color,color,transform] duration-150 ease-out-quint select-none active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        // Görünüm globals.css içindeki .metal-solid ve .metal-outline sınıflarında.
        solid: 'metal-solid',
        outline: 'metal-outline text-ink',
        ghost: 'text-ink-2 hover:bg-wash hover:text-ink',
      },
      size: { sm: 'h-8 px-3', md: 'h-10 px-4', lg: 'h-12 px-6 text-[15px]', icon: 'size-10' },
    },
    defaultVariants: { variant: 'solid', size: 'md' },
  },
);

export function Button({
  variant,
  size,
  className,
  ...props
}: React.ComponentProps<'button'> & VariantProps<typeof button>) {
  return <button className={cn(button({ variant, size }), className)} {...props} />;
}

export const control =
  'mt-1.5 block h-11 w-full rounded-lg border border-line bg-wash px-3 text-[15px] font-normal text-ink transition-colors placeholder:text-ink-3 hover:border-line-strong focus:border-ink focus:bg-paper focus:outline-none';

export function Field({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <label className={cn('block text-[13px] font-medium text-ink-2', className)}>
      {label}
      {children}
    </label>
  );
}

export function Card({ className, ...props }: React.ComponentProps<'div'>) {
  return <div className={cn('rounded-2xl bg-paper shadow-card', className)} {...props} />;
}

export function PageTitle({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.03em]">{title}</h1>
        {children && <p className="mt-1.5 text-ink-2">{children}</p>}
      </div>
      {action}
    </header>
  );
}

export function SectionTitle({ children, count }: { children: React.ReactNode; count?: number }) {
  return (
    <h2 className="mt-10 mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-3">
      {children}
      {count !== undefined && <span className="font-mono tracking-normal">{count}</span>}
    </h2>
  );
}

export function Avatar({ name, inverted }: { name: string; inverted?: boolean }) {
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toLocaleUpperCase('tr'))
    .join('');
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex size-10 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold',
        inverted ? 'bg-paper text-ink' : 'bg-primary text-on-primary',
      )}
    >
      {initials}
    </span>
  );
}

export function Badge({ solid, signal, children }: { solid?: boolean; signal?: boolean; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium',
        signal ? 'bg-signal text-lcd' : solid ? 'bg-primary text-on-primary' : 'border border-line-strong text-ink-2',
      )}
    >
      {children}
    </span>
  );
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-line-strong px-6 py-12 text-center">
      <p className="font-medium">{title}</p>
      {children && <p className="mt-1 text-sm text-ink-3">{children}</p>}
    </div>
  );
}
