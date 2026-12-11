import type { Db } from './db.ts';
import { decrypt } from './crypto.ts';
import type { Interval } from './slots.ts';

// Kurumsal SMTP ayarlıysa ziyaretçiye e-postayı uygulama atar; Google'ın takvim sahibinin adresinden davet
// göndermesi kapatılır.
const guestUpdates = () => (process.env.SMTP_USER && process.env.SMTP_PASS ? 'none' : 'all');

export const googleConfigured = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
export const appUrl = () => (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
const redirectUri = () => `${appUrl()}/api/google/callback`;

export const LOGIN_SCOPES = ['openid', 'email', 'profile'];
export const CALENDAR_SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/calendar.freebusy',
  'https://www.googleapis.com/auth/calendar.events',
];
// Verilmezse bağlantı yine çalışır; yalnızca ilgili özellik kapalı kalır.
export const CALENDAR_LIST_SCOPE = 'https://www.googleapis.com/auth/calendar.calendarlist.readonly';
export const MAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
export const OPTIONAL_SCOPES = [CALENDAR_LIST_SCOPE, MAIL_SCOPE];

export function authUrl(state: string, intent: 'login' | 'calendar'): string {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: (intent === 'login' ? LOGIN_SCOPES : [...CALENDAR_SCOPES, ...OPTIONAL_SCOPES]).join(' '),
    state,
    ...(intent === 'calendar' ? { access_type: 'offline', prompt: 'consent' } : {}),
  }).toString();
  return url.toString();
}

async function tokenRequest(body: Record<string, string>) {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      ...body,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const json = await response.json();
  if (!response.ok) throw Object.assign(new Error(`Google token: ${json.error}`), { code: json.error });
  return json as { access_token: string; refresh_token?: string; id_token?: string; scope: string };
}

export async function exchangeCode(code: string) {
  const tokens = await tokenRequest({ code, grant_type: 'authorization_code', redirect_uri: redirectUri() });
  // id_token doğrudan Google'dan TLS üzerinden geldiği için imzayı ayrıca doğrulamaya gerek yok (OIDC 3.1.3.7).
  const claims = JSON.parse(Buffer.from(tokens.id_token!.split('.')[1], 'base64url').toString());
  return { tokens, email: String(claims.email).toLowerCase(), verified: Boolean(claims.email_verified), name: String(claims.name ?? '') };
}

async function accessToken(db: Db, userId: number): Promise<string> {
  const [row] = await db.query('SELECT refresh_token FROM calendar_connections WHERE user_id = $1', [userId]);
  if (!row) throw new Error('Takvim bağlı değil.');
  try {
    const tokens = await tokenRequest({ grant_type: 'refresh_token', refresh_token: decrypt(row.refresh_token) });
    await db.query('UPDATE calendar_connections SET broken = false WHERE user_id = $1', [userId]);
    return tokens.access_token;
  } catch (error: any) {
    if (error.code === 'invalid_grant') {
      await db.query('UPDATE calendar_connections SET broken = true WHERE user_id = $1', [userId]);
    }
    throw error;
  }
}

async function calendarApi(token: string, method: string, path: string, body?: unknown) {
  const response = await fetch(`https://www.googleapis.com/calendar/v3${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 204 || (method === 'DELETE' && response.status === 410)) return null;
  if (!response.ok) throw new Error(`Google Takvim ${response.status}: ${await response.text()}`);
  return response.json();
}

/** Dolu saat için bakılacak takvimler: kişinin Google'da işaretli tuttuğu, yazabildiği takvimler. */
async function busyCalendarIds(db: Db, userId: number, token: string): Promise<string[]> {
  const [row] = await db.query('SELECT scopes FROM calendar_connections WHERE user_id = $1', [userId]);
  if (!row?.scopes.split(' ').includes(CALENDAR_LIST_SCOPE)) return ['primary'];
  const json: any = await calendarApi(token, 'GET', '/users/me/calendarList?minAccessRole=writer&maxResults=250');
  const others = (json.items ?? []).filter((c: any) => c.selected && !c.primary).map((c: any) => String(c.id));
  return ['primary', ...others].slice(0, 50); // freeBusy en fazla 50 takvim alır
}

export async function freeBusy(db: Db, userId: number, from: number, to: number): Promise<Interval[]> {
  const token = await accessToken(db, userId);
  const ids = await busyCalendarIds(db, userId, token);
  const json: any = await calendarApi(token, 'POST', '/freeBusy', {
    timeMin: new Date(from).toISOString(),
    timeMax: new Date(to).toISOString(),
    items: ids.map((id) => ({ id })),
  });
  return ids.flatMap((id) => {
    const calendar = json.calendars[id];
    if (!calendar || calendar.errors?.length) throw new Error('Google takvimi okunamadı.');
    return calendar.busy.map((b: any) => ({ start: Date.parse(b.start), end: Date.parse(b.end) }));
  });
}

/** Etkinliğin Google'daki son hali. null: silinmiş veya iptal edilmiş. */
export type RemoteEvent = { start: number; end: number; meetUrl: string | null } | 'skip' | null;

export async function getEvent(db: Db, userId: number, eventId: string): Promise<RemoteEvent> {
  const token = await accessToken(db, userId);
  const response = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 404 || response.status === 410) return null;
  if (!response.ok) throw new Error(`Google Takvim ${response.status}`);
  const event: any = await response.json();
  if (event.status === 'cancelled') return null;
  // Tüm güne çevrilen etkinliğin saati yoktur; randevu olduğu gibi bırakılır.
  if (!event.start?.dateTime || !event.end?.dateTime) return 'skip';
  return { start: Date.parse(event.start.dateTime), end: Date.parse(event.end.dateTime), meetUrl: event.hangoutLink ?? null };
}

export type Mail = { to: string; subject: string; text: string; fromName?: string };

/** Bağlı Google hesabından e-posta gönderir (Gmail API). */
export async function sendMail(db: Db, userId: number, mail: Mail) {
  const token = await accessToken(db, userId);
  const base64 = (value: string) => Buffer.from(value, 'utf8').toString('base64');
  const message = [
    `To: ${mail.to.replace(/[\r\n,<>]/g, '')}`,
    `Subject: =?UTF-8?B?${base64(mail.subject)}?=`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64(mail.text).replace(/.{76}/g, '$&\r\n'),
  ].join('\r\n');
  const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ raw: Buffer.from(message).toString('base64url') }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Gmail ${response.status}: ${await response.text()}`);
}

export type CalendarEvent = {
  summary: string;
  description: string;
  start: Date;
  end: Date;
  attendees: string[];
  location?: string;
  meet: boolean;
  requestId: string;
};

export async function insertEvent(db: Db, userId: number, event: CalendarEvent) {
  const token = await accessToken(db, userId);
  const json: any = await calendarApi(
    token,
    'POST',
    `/calendars/primary/events?sendUpdates=${guestUpdates()}&conferenceDataVersion=1`,
    {
      summary: event.summary,
      description: event.description,
      location: event.location,
      start: { dateTime: event.start.toISOString() },
      end: { dateTime: event.end.toISOString() },
      attendees: event.attendees.map((email) => ({ email })),
      // Bu hatırlatmalar takvim sahibine gider; ziyaretçiye hatırlatmayı jobs.ts yollar.
      reminders: { useDefault: false, overrides: [{ method: 'email', minutes: 1440 }, { method: 'popup', minutes: 10 }] },
      conferenceData: event.meet
        ? { createRequest: { requestId: event.requestId, conferenceSolutionKey: { type: 'hangoutsMeet' } } }
        : undefined,
    },
  );
  return { id: json.id as string, meetUrl: (json.hangoutLink as string | undefined) ?? null };
}

export async function moveEvent(db: Db, userId: number, eventId: string, start: Date, end: Date) {
  const token = await accessToken(db, userId);
  await calendarApi(token, 'PATCH', `/calendars/primary/events/${encodeURIComponent(eventId)}?sendUpdates=${guestUpdates()}`, {
    start: { dateTime: start.toISOString() },
    end: { dateTime: end.toISOString() },
  });
}

export async function deleteEvent(db: Db, userId: number, eventId: string) {
  const token = await accessToken(db, userId);
  await calendarApi(token, 'DELETE', `/calendars/primary/events/${encodeURIComponent(eventId)}?sendUpdates=${guestUpdates()}`);
}
