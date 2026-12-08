// Sürekli açık sunucu olmayan barındırmada (Vercel) arka plan işlerini dışarıdan tetikler.
// Yalnızca "Authorization: Bearer <CRON_SECRET>" ile çalışır; anahtar ayarlı değilse herkese kapalıdır.
import { timingSafeEqual } from 'node:crypto';
import { sha256 } from '../../../lib/crypto.ts';
import { runJobs } from '../../../lib/jobs.ts';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function allowed(request: Request) {
  const secret = process.env.CRON_SECRET ?? '';
  if (secret.length < 16) return false;
  const given = request.headers.get('authorization') ?? '';
  return timingSafeEqual(Buffer.from(sha256(given)), Buffer.from(sha256(`Bearer ${secret}`)));
}

export async function GET(request: Request) {
  if (!allowed(request)) return Response.json({ ok: false }, { status: 401 });
  try {
    return Response.json({ ok: true, ...(await runJobs()) });
  } catch (error) {
    // Ayrıntı yalnızca sunucu kaydına yazılır.
    console.error('Arka plan işi başarısız:', (error as Error).message);
    return Response.json({ ok: false }, { status: 500 });
  }
}
