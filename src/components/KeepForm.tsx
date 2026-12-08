'use client';

// Hata dönünce yazılanları silmeyen form. React, <form action> ile gönderilen formu
// sonradan sıfırlar; bu yüzden gönderim onSubmit içinde elle başlatılır.
import { startTransition, useActionState } from 'react';
import { Message } from './Message.tsx';
import { MainButton } from './MainButton.tsx';

export function KeepForm({
  action,
  className,
  submitLabel,
  pendingLabel,
  children,
}: {
  /** Hata metni döndürür; başarıda kendisi yönlendirir. */
  action: (previous: string | null, form: FormData) => Promise<string | null>;
  className?: string;
  submitLabel: string;
  pendingLabel: string;
  children: React.ReactNode;
}) {
  const [error, submit, pending] = useActionState(action, null);
  return (
    <form
      action={submit}
      className={className}
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => submit(data));
      }}
    >
      {children}
      {/* Hata, basılan düğmenin hemen üstünde görünür. */}
      {error && !pending && (
        <div className="sm:col-span-2 [&>div]:mb-0">
          <Message hata={error} />
        </div>
      )}
      <MainButton label={pending ? pendingLabel : submitLabel} disabled={pending} className="sm:col-span-2" />
    </form>
  );
}
