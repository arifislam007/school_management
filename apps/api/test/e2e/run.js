// Runs every *.e2e.js suite in order against E2E_BASE_URL (default http://localhost:8090).
// Normally started by `pnpm test:e2e`, which creates and removes a throwaway stack.
const fs = require('node:fs');
const path = require('node:path');
const { results, session, login } = require('./lib');

(async () => {
  const only = process.argv[2];
  const files = fs
    .readdirSync(__dirname)
    .filter((f) => f.endsWith('.e2e.js') && (!only || f.includes(only)))
    .sort();
  session.token = await login();
  if (!session.token) {
    console.error('Could not log in as the seeded admin. Is the test stack running with a fresh database?');
    process.exit(2);
  }
  for (const f of files) {
    try {
      await require(path.join(__dirname, f))();
    } catch (err) {
      results.fail++;
      results.failures.push(`${f}: crashed: ${err.stack || err}`);
      console.error(err);
    }
  }
  console.log(`\n${results.pass} passed, ${results.fail} failed`);
  if (results.failures.length) console.log('\nFailures:\n - ' + results.failures.join('\n - '));
  process.exit(results.fail ? 1 : 0);
})();
