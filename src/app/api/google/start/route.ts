import { NextResponse, type NextRequest } from 'next/server';
import { appUrl, authUrl, googleConfigured } from '../../../../lib/google.ts';
import { randomToken } from '../../../../lib/crypto.ts';
import { cookieOptions, currentUser } from '../../../../lib/server.ts';

export async function GET(request: NextRequest) {
  const intent = request.nextUrl.searchParams.get('amac') === 'calendar' ? 'calendar' : 'login';
  if (!googleConfigured() || (intent === 'calendar' && !(await currentUser()))) {
    return NextResponse.redirect(`${appUrl()}/giris`);
  }
  const state = `${intent}.${randomToken()}`;
  const response = NextResponse.redirect(authUrl(state, intent));
  response.cookies.set('google_state', state, cookieOptions(600));
  return response;
}
