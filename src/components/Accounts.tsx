// "Hesaplar" sayfasının görünümü: onay bekleyenler saat ekranında, ekip kartlarında şirket erişimi.
import { MIN_LENGTH } from '../lib/password.ts';
import type { SignupRequest } from '../lib/signup.ts';
import { Badge, Button, Card, cn, control } from './ui.tsx';

type Company = { id: number; name: string };
export type Member = { id: number; name: string; email: string; has_password: boolean; roles: Record<number, string> };
type Action = (form: FormData) => Promise<void>;

function Initials({ name }: { name: string }) {
  const letters = name.split(/\s+/).slice(0, 2).map((p) => p.charAt(0).toLocaleUpperCase('tr')).join('');
  return <span aria-hidden="true" className="crm-avatar">{letters}</span>;
}

export function Requests({ requests, companies, approve, reject }: { requests: SignupRequest[]; companies: Company[]; approve: Action; reject: Action }) {
  if (!requests.length) return <div className="heat p-6! text-center text-sm!">Onay bekleyen hesap yok.</div>;
  return (
    <ul className="grid gap-3">
      {requests.map((r) => (
        <li key={r.id}>
          <form action={approve} className="heat grid gap-3 p-4! text-sm!">
            <input type="hidden" name="requestId" value={r.id} />
            <div className="flex flex-wrap items-center gap-3">
              <Initials name={r.name} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-[#eef5ea]">{r.name}</p>
                <p className="truncate text-xs">{r.email}</p>
              </div>
              {r.existing && <span className="rounded-full border border-lime/50 px-2.5 py-1 text-xs font-bold text-lime">Kayıtlı kişi</span>}
              <span className={cn('rounded-full px-2.5 py-1 text-xs font-bold', r.verified ? 'bg-lime text-[#101815]' : 'border border-dashed border-lime/50')}>
                {r.verified ? 'Google doğruladı' : 'E-posta doğrulanmadı'}
              </span>
            </div>
            {companies.length > 0 && (
              <fieldset className="flex flex-wrap items-center gap-2">
                <legend className="sr-only">{r.name} için şirket erişimi</legend>
                {companies.map((c) => (
                  <label key={c.id} className="cursor-pointer">
                    <input type="checkbox" name="company" value={c.id} className="peer sr-only" />
                    <span className="block rounded-full border border-lime/30 px-3 py-1.5 text-xs font-semibold transition-colors peer-checked:border-lime peer-checked:bg-lime peer-checked:text-[#101815] peer-focus-visible:outline-2 peer-focus-visible:outline-lime">
                      {c.name}
                    </span>
                  </label>
                ))}
              </fieldset>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm">Onayla</Button>
              <button type="submit" formAction={reject} className="cursor-pointer rounded-full px-3 text-sm font-semibold text-[#eef5ea] underline underline-offset-4 hover:text-lime">Reddet</button>
            </div>
          </form>
        </li>
      ))}
    </ul>
  );
}

export function Team({ members, companies, save, assignPassword }: { members: Member[]; companies: Company[]; save: Action; assignPassword: Action }) {
  if (!members.length) return <Card className="p-4 text-sm text-ink-3">Henüz ekipten kimse yok.</Card>;
  return (
    <ul className="grid gap-3">
      {members.map((m) => (
        <li key={m.id}>
          <Card className="grid gap-4 p-4">
            <div className="flex items-center gap-3">
              <Initials name={m.name} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{m.name}</p>
                <p className="truncate text-sm text-ink-3">{m.email}</p>
              </div>
              {!m.has_password && <Badge>Şifresiz</Badge>}
            </div>
            <form action={save} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="userId" value={m.id} />
              {companies.map((c) => (
                <label key={c.id} className="grid min-w-36 flex-1 gap-1 text-xs font-medium text-ink-2">
                  <span className="truncate">{c.name}</span>
                  <select className={cn(control, 'mt-0')} name={`role-${c.id}`} defaultValue={m.roles[c.id] ?? 'none'}>
                    <option value="none">Erişim yok</option>
                    <option value="member">Üye</option>
                    <option value="admin">Yönetici</option>
                  </select>
                </label>
              ))}
              {companies.length ? <Button size="sm">Erişimi kaydet</Button> : <p className="text-sm text-ink-3">Önce şirket ekleyin.</p>}
            </form>
            <details>
              <summary className="cursor-pointer text-sm text-ink-3">Şifre {m.has_password ? 'sıfırla' : 'ver'}</summary>
              <form action={assignPassword} className="mt-3 flex flex-wrap items-center gap-3">
                <input type="hidden" name="userId" value={m.id} />
                <input className={cn(control, 'mt-0 w-56')} name="password" type="password" required minLength={MIN_LENGTH} maxLength={200} autoComplete="new-password" placeholder="Yeni şifre" aria-label={`${m.name} için yeni şifre`} />
                <Button variant="outline" size="sm">Kaydet</Button>
              </form>
            </details>
          </Card>
        </li>
      ))}
    </ul>
  );
}
