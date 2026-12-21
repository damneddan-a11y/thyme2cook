// Verifies the caller's Firebase ID token so only signed in users can spend the AI quota.
// Optional env var ALLOWED_EMAILS (comma separated) narrows this to named people.
const PROJECT = 'thyme2cook-f049a';
const JWKS = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

const bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const json = s => JSON.parse(new TextDecoder().decode(bytes(s)));

export const reply = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export async function verifyUser(request, env, fetchKeys = () => fetch(JWKS).then(r => r.json())) {
  try {
    const token = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
    const [head, body, signature] = token.split('.');
    const header = json(head), claims = json(body), now = Date.now() / 1000;
    if (header.alg !== 'RS256') return null;
    if (claims.aud !== PROJECT || claims.iss !== `https://securetoken.google.com/${PROJECT}`) return null;
    if (!claims.sub || claims.exp < now || claims.iat > now + 60) return null;
    const jwk = (await fetchKeys()).keys.find(k => k.kid === header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, bytes(signature), new TextEncoder().encode(`${head}.${body}`));
    if (!ok) return null;
    const allowed = (env.ALLOWED_EMAILS || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
    if (allowed.length && !(claims.email_verified && allowed.includes(String(claims.email).toLowerCase()))) return null;
    return claims;
  } catch {
    return null;
  }
}
