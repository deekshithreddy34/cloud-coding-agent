import assert from 'node:assert/strict';

function httpsOrigin(value, label) {
  const url = new URL(value);
  assert.equal(url.protocol, 'https:', label + ' must use HTTPS');
  assert.equal(url.origin, value, label + ' must be an origin without a trailing slash');
  return url.origin;
}

const [api, frontend] = process.argv.slice(2);
if (!api || !frontend) {
  throw new Error('Usage: node scripts/smoke-production.mjs API_ORIGIN FRONTEND_ORIGIN');
}

const apiOrigin = httpsOrigin(api, 'API_ORIGIN');
const frontendOrigin = httpsOrigin(frontend, 'FRONTEND_ORIGIN');

function request(url, method = 'GET') {
  return fetch(url, { method, redirect: 'manual', signal: AbortSignal.timeout(20_000) });
}

async function checkHealth(path) {
  const response = await request(apiOrigin + path);
  assert.equal(response.status, 200, path + ' HTTP status');
  assert.deepEqual(await response.json(), { ok: true }, path + ' response');
  console.log(path + ' returned HTTP 200');
}

await Promise.all(['/health', '/ready'].map(checkHealth));

const internal = await request(apiOrigin + '/internal/runs/claim', 'POST');
assert.equal(internal.status, 404, 'Worker claim endpoint must be hidden on the public proxy');
console.log('Public proxy hides the worker claim endpoint');

const page = await request(frontendOrigin + '/');
assert.equal(page.status, 200, 'Frontend HTTP status');
assert.match(page.headers.get('content-type') ?? '', /^text\/html\b/);
assert.match(await page.text(), /id=["']root["']/);
console.log('Frontend returned the app HTML');

const session = await request(frontendOrigin + '/api/me');
assert.equal(session.status, 401, 'Anonymous session request through the frontend');
assert.match(session.headers.get('content-type') ?? '', /^application\/json\b/);

const oauth = await request(frontendOrigin + '/api/auth/github');
assert.equal(oauth.status, 302, 'OAuth start HTTP status');
const redirect = new URL(oauth.headers.get('location'));
assert.equal(redirect.origin + redirect.pathname, 'https://github.com/login/oauth/authorize');
assert.equal(redirect.searchParams.get('redirect_uri'), frontendOrigin + '/api/auth/github/callback');
assert.ok(redirect.searchParams.has('state'), 'OAuth state is missing');
assert.equal(redirect.searchParams.get('code_challenge_method'), 'S256');
const cookie = oauth.headers.get('set-cookie') ?? '';
assert.match(cookie, /\bHttpOnly\b/i);
assert.match(cookie, /\bSecure\b/i);
assert.match(cookie, /\bSameSite=Lax\b/i);
console.log('Same-origin API and OAuth start checks passed');
