import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';

const site = new URL(process.argv[2]);
assert.equal(site.protocol, 'https:');
const timeout = () => ({ signal: AbortSignal.timeout(20000) });

async function call(path, options = {}, status = 200) {
  const response = await fetch(new URL(path, site), { ...timeout(), ...options });
  assert.equal(response.status, status, path);
  return response;
}

const ui = await call('/');
assert.match(await ui.text(), /PropertySphere/);
assert.equal((await (await call('/api/v1/ready')).json()).data.status, 'ready');
assert.ok((await (await call('/api/v1/listings?q=Elm%20Court')).json()).data.length);
await call('/api/v1/internal/reminders', {}, 401);
console.log('HTTPS frontend, PostgreSQL readiness, synthetic listings and cron authentication verified');

const secret = process.env.CLOUD_DEMO_SECRET;
if (secret) {
  const login = await call('/api/v1/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'owner@propertysphere.test',
      password: createHmac('sha256', secret).update('owner').digest('base64url'),
    }),
  });
  const cookie = login.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /Secure/i);
  const { data: { token } } = await login.json();
  const auth = { headers: { Authorization: `Bearer ${token}` } };
  assert.equal((await (await call('/api/v1/me', auth)).json()).data.role, 'owner');
  for (const report of ['portfolio', 'areas']) {
    const result = await (await call(`/api/v1/analytics/${report}`, auth)).json();
    assert.ok(result.data && Object.keys(result.data).length > 1, report);
  }
  await call('/api/v1/logout', { method: 'POST', headers: { Cookie: cookie.split(';')[0] } });
  console.log('Owner login, secure session, private FastAPI reports and logout verified');
}
