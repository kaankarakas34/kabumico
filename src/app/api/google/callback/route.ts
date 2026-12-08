import { NextResponse, type NextRequest } from 'next/server';
import { getDb } from '../../../../lib/db.ts';
import { appUrl, CALENDAR_SCOPES, exchangeCode } from '../../../../lib/google.ts';
import { ensureUser, InputError, isSuperAdmin } from '../../../../lib/admin.ts';
import { requestWithGoogle } from '../../../../lib/signup.ts';
import { encrypt } from '../../../../lib/crypto.ts';
import { currentUser, startSession, withMessage } from '../../../../lib/server.ts';

const go = (path: string) => {
  const response = NextResponse.redirect(`${appUrl()}${path}`);
  response.cookies.delete('google_state');
  return response;
};

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const code = params.get('code');
  const state = params.get('state');
  if (!code || !state || state !== request.cookies.get('google_state')?.value) {
    return go(withMessage('/giris', 'hata', 'Google girişi tamamlanamadı.'));
  }

  const db = await getDb();
  const { tokens, email, verified, name } = await exchangeCode(code);

  if (state.startsWith('calendar.')) {
    const user = await currentUser();
    if (!user) return go('/giris');
    const granted = tokens.scope.split(' ');
    const complete = CALENDAR_SCOPES.filter((s) => s.startsWith('https://')).every((s) => granted.includes(s));
    if (!tokens.refresh_token || !complete) {
      return go(withMessage('/panel', 'hata', 'Takvim izinlerinin tamamını onaylamanız gerekiyor.'));
    }
    await db.query(
      `INSERT INTO calendar_connections (user_id, google_email, refresh_token, scopes) VALUES ($1,$2,$3,$4)
       ON CONFLICT (user_id) DO UPDATE SET google_email = excluded.google_email,
         refresh_token = excluded.refresh_token, scopes = excluded.scopes, broken = false`,
      [user.id, email, encrypt(tokens.refresh_token), tokens.scope],
    );
    return go(withMessage('/panel', 'tamam', 'Google Takvim bağlandı.'));
  }

  if (!verified) return go(withMessage('/giris', 'hata', 'Google e-postası doğrulanmamış.'));
  let [user] = await db.query('SELECT * FROM users WHERE email = $1', [email]);
  if (!user && isSuperAdmin({ email })) user = await ensureUser(db, email, email.split('@')[0]);
  if (!user) {
    // Tanımayan adres hesap sayılmaz; yönetici onayına düşer.
    try {
      await requestWithGoogle(db, name, email);
    } catch (error) {
      if (!(error instanceof InputError)) throw error;
      return go(withMessage('/giris', 'hata', error.message));
    }
    return go(withMessage('/kayit', 'tamam', 'İsteğiniz alındı. Yönetici onaylayınca Google ile giriş yapabilirsiniz.'));
  }
  await startSession(user.id);
  return go('/panel');
}
