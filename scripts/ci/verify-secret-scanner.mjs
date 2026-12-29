import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
const dir = mkdtempSync(join(tmpdir(), 'tcte-secret-drill-'));
const scanner = process.argv[2];
const config = resolve('.gitleaks.toml');
const token = randomBytes(32).toString('hex');
function git(...args) {
  const result = spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  assert.equal(result.status, 0, 'Synthetic repository setup failed');
}
try {
  git('init', '-q');
  git('config', 'user.email', 'ci@example.invalid'); git('config', 'user.name', 'CI fixture');
  writeFileSync(join(dir, 'fixture.env'), `API_KEY=${token}\n`);
  git('add', '.'); git('commit', '-qm', 'Synthetic fixture');
  rmSync(join(dir, 'fixture.env')); git('add', '-u'); git('commit', '-qm', 'Delete fixture');
  const report = join(dir, 'report.json');
  const result = spawnSync(scanner, ['git', '--redact', '--no-banner', '--config', config, '--report-format', 'json', '--report-path', report, dir], { encoding: 'utf8' });
  assert.equal(result.status, 1, 'Scanner must detect the deleted synthetic token in history');
  const output = readFileSync(report, 'utf8');
  assert.ok(JSON.parse(output).length > 0);
  assert.ok(!`${output}${result.stdout}${result.stderr}`.includes(token), 'Scanner leaked raw fixture value');
  console.log('Secret scanner drill passed: deleted token detected; all output redacted.');
} finally { rmSync(dir, { recursive: true, force: true }); }
