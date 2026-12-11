// Ziyaretçinin kendi takvimine eklemesi için bağlantı ve .ics dosyası. Google bağlantısı gerektirmez.
export type CalendarEntry = {
  token: string;
  title: string;
  starts_at: string | Date;
  ends_at: string | Date;
  meet_url?: string | null;
  location_detail?: string | null;
};

const stamp = (value: string | Date) => new Date(value).toISOString().replace(/[-:]|\.\d{3}/g, '');
const place = (entry: CalendarEntry) => entry.meet_url || entry.location_detail || '';
const details = (entry: CalendarEntry) => (entry.meet_url ? `Görüşme saatinde bu linkten katılın: ${entry.meet_url}` : '');

export function googleCalendarUrl(entry: CalendarEntry) {
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({
    action: 'TEMPLATE',
    text: entry.title,
    dates: `${stamp(entry.starts_at)}/${stamp(entry.ends_at)}`,
    details: details(entry),
    location: place(entry),
  })}`;
}

/** Outlook "+" işaretini boşluk saymaz; bu yüzden boşluk %20 yazılır. */
const query = (fields: Record<string, string>) =>
  Object.entries(fields).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');

/** host: kişisel hesap outlook.live.com, iş veya okul hesabı outlook.office.com */
export function outlookCalendarUrl(entry: CalendarEntry, host: 'outlook.live.com' | 'outlook.office.com' = 'outlook.live.com') {
  return `https://${host}/calendar/0/deeplink/compose?${query({
    path: '/calendar/action/compose',
    rru: 'addevent',
    subject: entry.title,
    startdt: new Date(entry.starts_at).toISOString(),
    enddt: new Date(entry.ends_at).toISOString(),
    body: details(entry),
    location: place(entry),
  })}`;
}

export function yahooCalendarUrl(entry: CalendarEntry) {
  return `https://calendar.yahoo.com/?${query({
    v: '60',
    title: entry.title,
    st: stamp(entry.starts_at),
    et: stamp(entry.ends_at),
    desc: details(entry),
    in_loc: place(entry),
  })}`;
}

// Dosyayla eklenen takvim kendi hatırlatmasını kurar: 1 gün ve 30 dakika önce.
const alarm = (trigger: string, title: string) =>
  ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${title}`, `TRIGGER:${trigger}`, 'END:VALARM'];

const escape = (value: string) => value.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');

/** Apple Takvim, Outlook uygulaması ve diğer takvimler için. */
export function icsFile(entry: CalendarEntry, now = new Date()) {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//kabumi.co//randevu//TR',
    'BEGIN:VEVENT',
    `UID:${entry.token.slice(0, 16)}@kabumi.co`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(entry.starts_at)}`,
    `DTEND:${stamp(entry.ends_at)}`,
    `SUMMARY:${escape(entry.title)}`,
    `DESCRIPTION:${escape(details(entry))}`,
    `LOCATION:${escape(place(entry))}`,
    ...alarm('-P1D', escape(entry.title)),
    ...alarm('-PT30M', escape(entry.title)),
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
