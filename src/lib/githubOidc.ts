// GitHub Actions'ın imzalı kimlik belgesini (OIDC) doğrular. Böylece zamanlayıcı için paylaşılan
// gizli anahtar gerekmez: yalnızca bu deponun main dalındaki zamanlanmış iş kabul edilir.
import { createPublicKey, verify, type JsonWebKey } from 'node:crypto';

const ISSUER = 'https://token.actions.githubusercontent.com';
type Key = JsonWebKey & { kid?: string };

const githubKeys = async (): Promise<Key[]> => {
  const response = await fetch(`${ISSUER}/.well-known/jwks`, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`GitHub anahtarları alınamadı: ${response.status}`);
  return ((await response.json()) as { keys: Key[] }).keys;
};

export async function fromThisRepo(
  token: string,
  expected: { repository: string; audience: string },
  keys: () => Promise<Key[]> = githubKeys,
  now = Date.now() / 1000,
): Promise<boolean> {
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  let header: { alg?: string; kid?: string };
  let claims: Record<string, unknown>;
  try {
    [header, claims] = parts.slice(0, 2).map((p) => JSON.parse(Buffer.from(p, 'base64url').toString()));
  } catch {
    return false;
  }
  if (header?.alg !== 'RS256' || !header.kid) return false;
  // Önce ucuz denetimler; başkasının belgesi için GitHub'a istek atılmaz.
  if (
    claims?.iss !== ISSUER ||
    claims.aud !== expected.audience ||
    claims.repository !== expected.repository ||
    claims.ref !== 'refs/heads/main' ||
    !['schedule', 'workflow_dispatch'].includes(String(claims.event_name)) ||
    !(Number(claims.exp) > now) ||
    Number(claims.nbf ?? 0) > now + 60
  ) {
    return false;
  }
  const jwk = (await keys()).find((k) => k.kid === header.kid);
  if (!jwk) return false;
  return verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(parts[2]!, 'base64url'));
}
