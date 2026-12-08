import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { fromThisRepo } from '../src/lib/githubOidc.ts';

const pair = () => generateKeyPairSync('rsa', { modulusLength: 2048 });
const real = pair();
const keys = async () => [{ ...real.publicKey.export({ format: 'jwk' }), kid: 'k1' }];
const expected = { repository: 'ben/depo', audience: 'https://ornek.test' };
const good = {
  iss: 'https://token.actions.githubusercontent.com',
  aud: expected.audience,
  repository: expected.repository,
  ref: 'refs/heads/main',
  event_name: 'schedule',
  exp: Date.now() / 1000 + 300,
};

function token(claims: object, key = real.privateKey, header: object = { alg: 'RS256', kid: 'k1' }) {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const body = `${part(header)}.${part(claims)}`;
  return `${body}.${sign('RSA-SHA256', Buffer.from(body), key).toString('base64url')}`;
}

test('yalnızca bu deponun main dalındaki zamanlanmış işin imzalı belgesi kabul edilir', async () => {
  const ok = (value: string) => fromThisRepo(value, expected, keys);
  assert.equal(await ok(token(good)), true);
  for (const change of [
    { repository: 'baskasi/depo' },
    { aud: 'https://baska.test' },
    { ref: 'refs/heads/deneme' },
    { event_name: 'pull_request' },
    { iss: 'https://sahte.test' },
    { exp: 1 },
  ]) {
    assert.equal(await ok(token({ ...good, ...change })), false, JSON.stringify(change));
  }
  assert.equal(await ok(token(good, pair().privateKey)), false);
  assert.equal(await ok(token(good, real.privateKey, { alg: 'none', kid: 'k1' })), false);
  assert.equal(await ok('bozuk.belge'), false);
});
