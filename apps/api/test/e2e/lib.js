// Shared helpers for the end-to-end suites. Run with `pnpm test:e2e` from the repo root,
// which starts a throwaway stack (empty database + sample data) on E2E_BASE_URL.
const BASE = (process.env.E2E_BASE_URL || 'http://localhost:8090') + '/api';
const ADMIN = { username: process.env.E2E_ADMIN_USER || 'superadmin', password: process.env.E2E_ADMIN_PASSWORD || 'Admin@12345' };

const results = { pass: 0, fail: 0, failures: [] };
let currentSuite = '';

function suite(name) {
  currentSuite = name;
  console.log(`\n=== ${name}`);
}

function check(label, ok, detail = '') {
  if (ok) results.pass++;
  else {
    results.fail++;
    results.failures.push(`${currentSuite}: ${label}${detail ? ` (${detail})` : ''}`);
  }
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail && !ok ? `  (${detail})` : ''}`);
}

/** HTTP call. `opts.token` overrides the session; `opts.raw` returns the Response. */
async function call(method, path, body, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (opts.token !== null) headers.Authorization = `Bearer ${opts.token ?? session.token}`;
  let payload;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(BASE + path, { method, headers, body: payload, redirect: 'manual' });
  if (opts.raw) return res;
  const type = res.headers.get('content-type') || '';
  const data = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, data, headers: res.headers };
}

const session = { token: '' };

async function login(username = ADMIN.username, password = ADMIN.password) {
  const r = await call('POST', '/auth/login', { username, password }, { token: null });
  return r.data?.accessToken;
}

/** Polls a job until it finishes. */
async function waitJob(id, timeoutMs = 60_000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const r = await call('GET', `/jobs/${id}`);
    if (r.data.status === 'SUCCEEDED' || r.data.status === 'FAILED') return r.data;
    if (Date.now() > end) return r.data;
    await new Promise((res) => setTimeout(res, 700));
  }
}

function form(fields, file) {
  const fd = new FormData();
  if (file) fd.append('file', new Blob([file.buffer]), file.name);
  for (const [k, v] of Object.entries(fields || {})) if (v !== undefined && v !== null) fd.append(k, v);
  return fd;
}

/** Creates a user with the given role names; returns { id, token }. */
async function makeUser(username, roleNames, userType = 'TEACHER') {
  const roles = (await call('GET', '/roles')).data;
  const roleIds = roleNames.map((n) => roles.find((r) => r.name === n).id);
  const created = await call('POST', '/users', { username, fullName: username, userType, password: 'Passw0rd1', roleIds });
  return { id: created.data.id, token: await login(username, 'Passw0rd1') };
}

module.exports = { BASE, ADMIN, results, suite, check, call, session, login, waitJob, form, makeUser };
