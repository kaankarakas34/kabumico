import { Building2, CalendarDays, CalendarPlus, CalendarRange, Clock, Contact, Plus, Users } from 'lucide-react';
import { NavLink } from '../../components/client.tsx';
import { ProfileMenu } from '../../components/ProfileMenu.tsx';
import { redirect } from 'next/navigation';
import { getDb } from '../../lib/db.ts';
import { isSuperAdmin } from '../../lib/admin.ts';
import { endSession, requireUser } from '../../lib/server.ts';
import { Logo } from '../../components/Logo.tsx';

export const dynamic = 'force-dynamic';

async function logout() {
  'use server';
  await endSession();
  redirect('/giris');
}

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const db = await getDb();
  const companies = isSuperAdmin(user)
    ? await db.query('SELECT name, slug FROM companies ORDER BY name')
    : await db.query(
        `SELECT c.name, c.slug FROM companies c JOIN memberships m ON m.company_id = c.id
          WHERE m.user_id = $1 AND m.role = 'admin' AND c.active ORDER BY c.name`,
        [user.id],
      );

  const [{ waiting }] = isSuperAdmin(user)
    ? await db.query<{ waiting: number }>('SELECT count(*)::int AS waiting FROM signup_requests')
    : [{ waiting: 0 }];

  return (
    <div className="min-h-svh lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      <aside className="flex min-w-0 flex-col border-b border-line bg-paper lg:sticky lg:top-0 lg:h-svh lg:border-r lg:border-b-0">
        <p className="px-6 pt-6 pb-4"><Logo /></p>
        <nav aria-label="Panel" className="flex gap-1 overflow-x-auto px-3 pb-3 lg:min-h-0 lg:flex-col lg:overflow-y-auto">
          <NavLink href="/panel" icon={<CalendarDays />}>Bugün</NavLink>
          <NavLink href="/panel/takvim" icon={<CalendarRange />}>Ekip takvimi</NavLink>
          <NavLink href="/panel/yeni" icon={<CalendarPlus />}>Yeni randevu</NavLink>
          <NavLink href="/panel/musaitlik" icon={<Clock />}>Çalışma saatlerim</NavLink>
          <NavLink href="/panel/kontaklar" icon={<Contact />}>Kontaklar</NavLink>
          {companies.length > 0 && (
            <p className="hidden px-3 pt-6 pb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-3 lg:block">Şirketler</p>
          )}
          {companies.map((c) => (
            <NavLink key={c.slug} href={`/panel/sirket/${c.slug}`} icon={<Building2 />}>{c.name}</NavLink>
          ))}
          {isSuperAdmin(user) && <NavLink href="/panel/sirketler" icon={<Plus />}>Şirketler</NavLink>}
          {isSuperAdmin(user) && <NavLink href="/panel/hesaplar" icon={<Users />}>Hesaplar{waiting > 0 ? ` (${waiting})` : ''}</NavLink>}
        </nav>
        <ProfileMenu name={user.name} email={user.email} logout={logout} />
      </aside>
      <main className="mx-auto w-full min-w-0 max-w-4xl has-[[data-wide]]:max-w-7xl px-4 py-8 sm:px-8 lg:py-12">{children}</main>
    </div>
  );
}
