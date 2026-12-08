import { listContacts, toCsv } from '../../../../lib/crm.ts';
import { getDb } from '../../../../lib/db.ts';
import { currentUser } from '../../../../lib/server.ts';

export const dynamic = 'force-dynamic';

// Dışa aktarma yalnızca kullanıcının yönettiği şirketlerin kontaklarını içerir.
export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) return new Response('Giriş gerekli', { status: 401 });
  const params = new URL(request.url).searchParams;
  const contacts = await listContacts(await getDb(), user, {
    search: params.get('q') ?? '',
    companyId: Number(params.get('sirket')) || undefined,
    status: params.get('durum') ?? '',
    from: params.get('bas') ?? '',
    to: params.get('bit') ?? '',
  });
  return new Response(toCsv(contacts.filter((c) => c.can_manage)), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="kontaklar.csv"',
      'Cache-Control': 'no-store',
    },
  });
}
