// Sunucu açılırken bir kez çalışır.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startJobs } = await import('./lib/jobs.ts');
    startJobs();
  }
}
