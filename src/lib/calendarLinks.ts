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

const escape = (value: string) => value.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');

/** Apple Takvim ve Outlook için. */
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
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
