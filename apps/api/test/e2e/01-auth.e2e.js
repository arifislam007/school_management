const { BASE, ADMIN, check, call, session, login, suite, makeUser } = require('./lib');

module.exports = async function authSuite() {
  suite('Auth, users and roles');
  const health = await call('GET', '/health', undefined, { token: null });
  check('health check is public and reports the database', health.status === 200 && health.data.db === 'up');

  check('wrong password is rejected', (await call('POST', '/auth/login', { username: ADMIN.username, password: 'nope' }, { token: null })).status === 401);
  const login1 = await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ADMIN) });
  const body = await login1.json();
  session.token = body.accessToken;
  check('admin can log in', login1.status === 200 && body.user.isSuperAdmin);
  const cookie = login1.headers.get('set-cookie') || '';
  check('refresh cookie is httpOnly and limited to /api/auth', /HttpOnly/i.test(cookie) && /Path=\/api\/auth/i.test(cookie) && /SameSite=Lax/i.test(cookie));
  check('access token is not stored in a cookie', !/accessToken/i.test(cookie));

  check('API refuses requests without a token', (await call('GET', '/users', undefined, { token: null })).status === 401);
  check('API refuses a forged token', (await call('GET', '/users', undefined, { token: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.bad' })).status === 401);

  // refresh rotation + reuse detection
  const rt = /rt=([^;]+)/.exec(cookie)?.[1];
  const r1 = await fetch(`${BASE}/auth/refresh`, { method: 'POST', headers: { Cookie: `rt=${rt}` } });
  check('refresh token can be used once', r1.status === 200);
  const r2 = await fetch(`${BASE}/auth/refresh`, { method: 'POST', headers: { Cookie: `rt=${rt}` } });
  check('reusing an old refresh token is rejected', r2.status === 401);
  const newRt = /rt=([^;]+)/.exec(r1.headers.get('set-cookie') || '')?.[1];
  const r3 = await fetch(`${BASE}/auth/refresh`, { method: 'POST', headers: { Cookie: `rt=${newRt}` } });
  check('reuse also ends the rest of that session', r3.status === 401);

  // users & permissions
  const weak = await call('POST', '/users', { username: 'weakpw', fullName: 'Weak', userType: 'STAFF', password: '123', roleIds: [] });
  check('weak passwords and missing roles are rejected', weak.status === 400 && weak.data.errors.password && weak.data.errors.roleIds);
  const acct = await makeUser('e2e_accountant', ['Accountant'], 'STAFF');
  check('accountant cannot list users', (await call('GET', '/users', undefined, { token: acct.token })).status === 403);
  check('accountant cannot create roles', (await call('POST', '/roles', { name: 'x' }, { token: acct.token })).status === 403);
  check('accountant can open the dashboard', (await call('GET', '/dashboard', undefined, { token: acct.token })).status === 200);

  const me = (await call('GET', '/auth/me')).data;
  check('cannot delete yourself', (await call('DELETE', `/users/${me.id}`)).status === 400);
  const roles = (await call('GET', '/roles')).data;
  const sa = roles.find((r) => r.name === 'SuperAdmin');
  check('SuperAdmin role cannot be deleted', (await call('DELETE', `/roles/${sa.id}`)).status === 403);
  const bogus = await call('POST', '/roles', { name: 'Bogus role', permissions: ['users:fly'] });
  check('unknown permission keys are rejected', bogus.status === 400);

  // role change takes effect
  const custom = await call('POST', '/roles', { name: 'Notice editor', permissions: ['notice:view', 'users:view'] });
  await call('PATCH', `/users/${acct.id}`, { roleIds: [custom.data.id] });
  await new Promise((r) => setTimeout(r, 200));
  const acctToken2 = await login('e2e_accountant', 'Passw0rd1');
  check('new role permissions apply after re-login', (await call('GET', '/users', undefined, { token: acctToken2 })).status === 200);

  // disabling a user cuts access
  await call('PATCH', `/users/${acct.id}`, { isActive: false });
  check('disabled user cannot log in', (await call('POST', '/auth/login', { username: 'e2e_accountant', password: 'Passw0rd1' }, { token: null })).status === 403);

  check('Swagger docs are served', (await fetch(`${BASE}/docs`)).status === 200);
  session.token = await login();

  // ---------------- login audit
  await call('POST', '/auth/login', { username: 'e2e_audit_nobody', password: 'Secret-Guess-123' }, { token: null });
  await call('POST', '/auth/login', { username: 'superadmin', password: 'Wrong-Pass-999' }, { token: null });
  const loginRes = await call('POST', '/auth/login', { username: 'superadmin', password: ADMIN.password }, { token: null, raw: true });
  const rtCookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];
  await call('POST', '/auth/logout', undefined, { token: null, headers: { cookie: rtCookie } });
  const authLog = (await call('GET', '/audit-logs?module=auth&pageSize=50')).data.items;
  const unknown = authLog.find((a) => a.action === 'LOGIN_FAILED' && a.after?.username === 'e2e_audit_nobody');
  check('failed login with an unknown username is audited', unknown?.after?.reason === 'unknown username', JSON.stringify(authLog.slice(0, 3)));
  check('failed login with a wrong password is audited', authLog.some((a) => a.action === 'LOGIN_FAILED' && a.after?.reason === 'wrong password'));
  check('disabled-account login attempt is audited', authLog.some((a) => a.action === 'LOGIN_FAILED' && a.after?.reason === 'account disabled'));
  check('successful login is audited', authLog.some((a) => a.action === 'LOGIN' && a.after?.username === 'superadmin' && a.ip));
  check('logout is audited', authLog.some((a) => a.action === 'LOGOUT'));
  check('the typed password is never stored in the audit log', !JSON.stringify(authLog).includes('Wrong-Pass-999') && !JSON.stringify(authLog).includes('Secret-Guess-123'));
  check('audit log can be filtered to failed logins', (await call('GET', '/audit-logs?action=LOGIN_FAILED')).data.items.every((a) => a.action === 'LOGIN_FAILED'));
};
