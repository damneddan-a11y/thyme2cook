import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyUser } from '../lib/auth.js';

const b64 = v => Buffer.from(v).toString('base64url');
const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1,0,1]), hash: 'SHA-256' }, true, ['sign','verify']);
const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k' };
const keys = async () => ({ keys: [jwk] });
async function request(over = {}) {
  const now = Math.floor(Date.now() / 1000);
  const data = b64(JSON.stringify({ alg: 'RS256', kid: 'k' })) + '.' + b64(JSON.stringify({ aud: 'thyme2cook-f049a', iss: 'https://securetoken.google.com/thyme2cook-f049a', sub: 'u', iat: now, exp: now + 600, email: 'a@b.com', email_verified: true, ...over }));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, Buffer.from(data));
  return new Request('https://x', { headers: { Authorization: `Bearer ${data}.${b64(sig)}` } });
}
test('tokens', async () => {
  assert.ok(await verifyUser(await request(), {}, keys));
  assert.equal(await verifyUser(await request({ exp: 1 }), {}, keys), null);
  assert.equal(await verifyUser(await request({ aud: 'other' }), {}, keys), null);
  assert.equal(await verifyUser(await request(), { ALLOWED_EMAILS: 'c@d.com' }, keys), null);
  assert.equal(await verifyUser(new Request('https://x'), {}, keys), null);
});
