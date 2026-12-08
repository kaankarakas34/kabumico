// Sunucu açılırken bir kez çalışır. Vercel'de süreç sürekli açık kalmaz; işleri /api/cron tetikler.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' && !process.env.VERCEL) {
    const { startJobs } = await import('./lib/jobs.ts');
    startJobs();
  }
}
