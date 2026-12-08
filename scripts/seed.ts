// Örnek veriler. Sunucu kapalıyken çalıştırın: npm run seed
import { getDb } from '../src/lib/db.ts';
import { addMember, createCompany, ensureUser, saveEventType } from '../src/lib/admin.ts';

const db = await getDb();
await ensureUser(db, 'admin@example.test', 'Yönetici');

for (const name of ['E4N', 'Overseas Marketing', 'Phronarch']) {
  const [existing] = await db.query('SELECT id FROM companies WHERE name = $1', [name]);
  if (existing) continue;
  const company = await createCompany(db, name);
  const demo = await addMember(db, company.id, 'demo@example.test', 'Demo Kişi', 'admin');
  for (const [title, durationMin] of [['30 dakikalık görüşme', 30], ['1 saatlik toplantı', 60]] as const) {
    await saveEventType(db, company.id, {
      name: title,
      description: '',
      durationMin,
      bufferMin: 0,
      minNoticeMin: 240,
      maxDays: 30,
      mode: 'single',
      locationKind: 'meet',
      locationDetail: '',
      hostIds: [demo.id],
    });
  }
  console.log(`Eklendi: ${name} → /${company.slug}`);
}
await db.close();
