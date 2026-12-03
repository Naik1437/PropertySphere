import {createServer} from 'node:http';

const origin = 'http://127.0.0.1:3000';
const port = 3001;
const tenantEmail = 'tenant@propertysphere.test';
const publicReads = new Set(['/', '/api/v1/ready', '/api/v1/listings']);
const tenantReads = new Set(['/api/v1/me', '/api/v1/notifications']);
const staticAsset = /^\/_next\/static\/(?:[\w.-]+\/)*[\w.-]+$/;

function error(response, status, message) {
  response.writeHead(status, {'content-type': 'application/json', 'cache-control': 'no-store'});
  response.end(JSON.stringify({error: {message}}));
}

function hasTenantToken(authorization) {
  const match = /^Bearer ([\w-]+)\.([\w-]+)\.([\w-]+)$/.exec(authorization || '');
  if (!match) return false;
  try {
    const claims = JSON.parse(Buffer.from(match[2], 'base64url').toString());
    // The upstream API still verifies the unchanged token and enforces its role.
    return claims.role === 'tenant';
  } catch {
    return false;
  }
}

async function loginBody(request) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request.iterator({destroyOnReturn: false})) {
    bytes += chunk.length;
    if (bytes > 4096) return;
    chunks.push(chunk);
  }
  try {
    const {email, password} = JSON.parse(Buffer.concat(chunks).toString());
    if (typeof email === 'string' && email.toLowerCase() === tenantEmail &&
        typeof password === 'string' && password.length > 0 && password.length <= 72) {
      return JSON.stringify({email: tenantEmail, password});
    }
  } catch {
    // Malformed input receives the same response as other disallowed logins.
  }
}

const gateway = createServer(async (request, response) => {
  const [path] = request.url.split('?', 1);
  const read = request.method === 'GET' || request.method === 'HEAD';
  const login = request.method === 'POST' && path === '/api/v1/login';
  const logout = request.method === 'POST' && path === '/api/v1/logout';
  const tenant = (read && tenantReads.has(path)) || logout;
  const asset = staticAsset.test(path) && !path.split('/').some(part => part === '.' || part === '..');
  if (!login && !tenant && !(read && (publicReads.has(path) || asset))) {
    return error(response, 404, 'Unavailable in the public demo');
  }
  if (tenant && !hasTenantToken(request.headers.authorization)) {
    return error(response, 401, 'Sign in with the demo tenant account');
  }

  try {
    const body = login ? await loginBody(request) : undefined;
    if (login && !body) return error(response, 403, 'Only the demo tenant can sign in here');
    const headers = {};
    if (tenant) headers.authorization = request.headers.authorization;
    if (logout && request.headers.cookie) headers.cookie = request.headers.cookie;
    if (login) headers['content-type'] = 'application/json';
    const upstream = await fetch(origin + request.url, {
      method: request.method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(15000),
    });
    // Do not allow a response to send the browser to an unfiltered origin.
    if (upstream.status >= 300 && upstream.status < 400) {
      return error(response, 502, 'Unexpected upstream redirect');
    }
    let payload;
    if (login && upstream.ok) {
      payload = await upstream.json();
      if (payload.data?.role !== 'tenant' || !hasTenantToken('Bearer ' + payload.data.token)) {
        return error(response, 403, 'Only the demo tenant can sign in here');
      }
    }
    const outgoing = {'cache-control': asset ? 'public, max-age=31536000, immutable' : 'no-store'};
    for (const name of ['content-type', 'x-content-type-options', 'content-security-policy']) {
      if (upstream.headers.has(name)) outgoing[name] = upstream.headers.get(name);
    }
    const cookies = upstream.headers.getSetCookie();
    if ((login || logout) && cookies.length) outgoing['set-cookie'] = cookies;
    const content = payload ? JSON.stringify(payload) : Buffer.from(await upstream.arrayBuffer());
    response.writeHead(upstream.status, outgoing);
    response.end(content);
  } catch {
    error(response, 502, 'Public demo upstream unavailable');
  }
});

gateway.listen(port, '127.0.0.1', () => {
  console.log(`Public demo gateway listening on http://127.0.0.1:${port}`);
});
