import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
// Execute the actual workflow gate expression with missing and failed prerequisites.
const source = readFileSync(new URL('../../.github/workflows/security.yml', import.meta.url), 'utf8');
const expression = source.match(/jq -e '([^']+)'/)[1];
test('security gate rejects missing, skipped, cancelled and failed prerequisite jobs', () => {
  const names = ['dependencies', 'secrets', 'sast', 'validation', 'containers'];
  const run = jobs => spawnSync('jq', ['-ne', '--argjson', 'jobs', JSON.stringify(jobs), '$jobs | ' + expression], { encoding: 'utf8', timeout: 5000 }).status;
  const success = Object.fromEntries(names.map(n => [n, { result: 'success' }]));
  assert.equal(run(success), 0);
  for (const name of names) for (const result of ['failure', 'skipped', 'cancelled', undefined]) {
    const jobs = structuredClone(success);
    if (result) jobs[name].result = result; else delete jobs[name];
    assert.notEqual(run(jobs), 0, `${name}: ${result}`);
  }
});
