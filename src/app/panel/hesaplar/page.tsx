import { redirect } from 'next/navigation';
import { getDb } from '../../../lib/db.ts';
import { InputError, isSuperAdmin } from '../../../lib/admin.ts';
import { setPassword } from '../../../lib/password.ts';
import { requireSuperAdmin, withMessage } from '../../../lib/server.ts';
import { approveRequest, pendingRequests, rejectRequest, setAccess, type Role } from '../../../lib/signup.ts';
import { Requests, Team, type Member } from '../../../components/Accounts.tsx';
import { Message } from '../../../components/Message.tsx';
import { PageTitle, SectionTitle } from '../../../components/ui.tsx';

export const dynamic = 'force-dynamic';

// Bu sayfadaki her işlem yalnızca süper admine açıktır.
async function run(work: () => Promise<string>) {
  let target: string;
  try {
    target = withMessage('/panel/hesaplar', 'tamam', await work());
  } catch (error) {
    if (!(error instanceof InputError)) throw error;
    target = withMessage('/panel/hesaplar', 'hata', error.message);
  }
  redirect(target);
}

async function approve(form: FormData) {
  'use server';
  await requireSuperAdmin();
  await run(async () => {
    const user = await approveRequest(await getDb(), Number(form.get('requestId')), form.getAll('company').map(Number));
    return `${user.email} onaylandı.`;
  });
}

async function reject(form: FormData) {
  'use server';
  await requireSuperAdmin();
  await run(async () => {
    await rejectRequest(await getDb(), Number(form.get('requestId')));
    return 'İstek reddedildi.';
  });
}

async function save(form: FormData) {
  'use server';
  await requireSuperAdmin();
  await run(async () => {
    const roles = [...form.entries()]
      .filter(([key]) => key.startsWith('role-'))
      .map(([key, value]) => ({ companyId: Number(key.slice(5)), role: String(value) as Role }));
    await setAccess(await getDb(), Number(form.get('userId')), roles);
    return 'Erişim kaydedildi.';
  });
}

// Şifreyi yalnızca süper admin atar; şirket yöneticisi başka şirkette de olan bir hesabı ele geçiremesin.
async function assignPassword(form: FormData) {
  'use server';
  await requireSuperAdmin();
  await run(async () => {
    await setPassword(await getDb(), Number(form.get('userId')), String(form.get('password') ?? ''));
    return 'Şifre kaydedildi. Kişiye güvenli bir yoldan iletin.';
  });
}

export default async function AccountsPage({ searchParams }: { searchParams: Promise<{ hata?: string; tamam?: string }> }) {
  const admin = await requireSuperAdmin();
  const { hata, tamam } = await searchParams;
  const db = await getDb();
  const [requests, companies, users, memberships] = await Promise.all([
    pendingRequests(db),
    db.query<{ id: number; name: string }>('SELECT id, name FROM companies ORDER BY name'),
    db.query<Omit<Member, 'roles'>>(`SELECT id, name, email, password_hash <> '' AS has_password FROM users ORDER BY name`),
    db.query<{ user_id: number; company_id: number; role: string }>('SELECT user_id, company_id, role FROM memberships'),
  ]);
  // Süper admin zaten her şeye erişir; kendi şifresini "Şifrem" sayfasından değiştirir.
  const members = users
    .filter((u) => u.id !== admin.id && !isSuperAdmin(u))
    .map((u) => ({ ...u, roles: Object.fromEntries(memberships.filter((m) => m.user_id === u.id).map((m) => [m.company_id, m.role])) }));

  return (
    <>
      <Message hata={hata} tamam={tamam} />
      <PageTitle title="Hesaplar">Yeni hesapları onaylayın, kimin hangi şirkete erişeceğini seçin.</PageTitle>
      <SectionTitle count={requests.length}>Onay bekleyenler</SectionTitle>
      <Requests requests={requests} companies={companies} approve={approve} reject={reject} />
      <SectionTitle count={members.length}>Ekip ve şirket erişimi</SectionTitle>
      <Team members={members} companies={companies} save={save} assignPassword={assignPassword} />
    </>
  );
}
