// Sürekli açık sunucu olmayan barındırmada (Vercel) arka plan işlerini dışarıdan tetikler.
// Kabul edilenler: veritabanı zamanlayıcısının anahtarı (cron_keys), bu deponun GitHub zamanlayıcısının imzalı
// kimlik belgesi, ya da ayarlıysa CRON_SECRET.
import { timingSafeEqual } from 'node:crypto';
import { sha256 } from '../../../lib/crypto.ts';
import { getDb } from '../../../lib/db.ts';
import { fromThisRepo } from '../../../lib/githubOidc.ts';
import { appUrl } from '../../../lib/google.ts';
import { runJobs } from '../../../lib/jobs.ts';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function allowed(request: Request) {
  const given = request.headers.get('authorization') ?? '';
  const secret = process.env.CRON_SECRET ?? '';
  if (secret.length >= 16 && timingSafeEqual(Buffer.from(sha256(given)), Buffer.from(sha256(`Bearer ${secret}`)))) return true;
  if (/^Bearer [\w-]{32,}$/.test(given)) {
    const [known] = await (await getDb()).query('SELECT 1 FROM cron_keys WHERE key = $1', [given.slice(7)]);
    if (known) return true;
  }
  // Depo adı Vercel'in sistem değişkenlerinden gelir; yoksa bu yol kapalıdır.
  const { VERCEL_GIT_REPO_OWNER: owner, VERCEL_GIT_REPO_SLUG: slug } = process.env;
  if (!owner || !slug || !given.startsWith('Bearer ')) return false;
  return fromThisRepo(given.slice(7), { repository: `${owner}/${slug}`, audience: appUrl() });
}

export async function GET(request: Request) {
  if (!(await allowed(request).catch(() => false))) return Response.json({ ok: false }, { status: 401 });
  try {
    return Response.json({ ok: true, ...(await runJobs()) });
  } catch (error) {
    // Ayrıntı yalnızca sunucu kaydına yazılır.
    console.error('Arka plan işi başarısız:', (error as Error).message);
    return Response.json({ ok: false }, { status: 500 });
  }
}
