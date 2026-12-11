// Randevunun takvim dosyası (Apple Takvim, Outlook). Adresi bilen zaten randevuyu yönetebilir.
import { getDb } from '../../../../lib/db.ts';
import { icsFile } from '../../../../lib/calendarLinks.ts';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const [row] = await (await getDb()).query(
    `SELECT b.token, b.starts_at, b.ends_at, b.meet_url, t.location_detail, t.name AS type_name, co.name AS company_name
       FROM bookings b
       JOIN event_types t ON t.id = b.event_type_id
       JOIN companies co ON co.id = b.company_id
      WHERE b.token = $1 AND b.status = 'confirmed'`,
    [token],
  );
  if (!row) return new Response('Bulunamadı', { status: 404 });
  return new Response(icsFile({ ...(row as any), title: `${row.company_name}: ${row.type_name}` }), {
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'content-disposition': 'attachment; filename="randevu.ics"',
      'cache-control': 'private, no-store',
    },
  });
}
