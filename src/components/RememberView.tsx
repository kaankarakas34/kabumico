'use client';

// Seçilen takvim görünümünü hatırlar; sayfa bir sonraki açılışta aynı görünümle gelir.
import { useEffect } from 'react';

export function RememberView({ name, value }: { name: string; value: string }) {
  useEffect(() => {
    document.cookie = `${name}=${value}; path=/panel; max-age=31536000; samesite=lax`;
  }, [name, value]);
  return null;
}
