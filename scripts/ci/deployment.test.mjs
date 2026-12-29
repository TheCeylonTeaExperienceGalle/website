import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, symlinkSync, readlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const revision = 'a'.repeat(40);
const old = 'b'.repeat(40);
const script = resolve('scripts/ci/deploy-remote.sh');
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'tcte-deploy-test-'));
  for (const p of ['bin', 'releases/new', 'releases/old']) mkdirSync(join(root, p), { recursive: true });
  writeFileSync(join(root, '.env.production'), 'SYNTHETIC_ONLY=true\n');
  const release = join(root, 'releases/new');
  writeFileSync(join(release, 'revision'), revision + '\n');
  writeFileSync(join(release, 'images.tar.gz'), 'synthetic image fixture');
  writeFileSync(join(release, 'compose.yml'), 'synthetic compose fixture');
  const sums = ['revision', 'images.tar.gz', 'compose.yml'].map(p => `${createHash('sha256').update(readFileSync(join(release, p))).digest('hex')}  ${p}`).join('\n');
  writeFileSync(join(release, 'SHA256SUMS'), sums + '\n');
  writeFileSync(join(root, 'releases/old/revision'), old + '\n');
  symlinkSync(join(root, 'releases/old'), join(root, 'current'));
  writeFileSync(join(root, 'bin/docker'), `#!/usr/bin/env bash
set -eu
printf '%s %s\\n' "$REVISION" "$*" >> "$TCTE_ROOT/docker.log"
if [[ "$*" == *pg_dump* ]]; then
  [[ "\u0024{FAIL_BACKUP:-0}" != 1 ]] || exit 1
  echo synthetic-backup
fi
if [[ "$*" == *'up -d --no-build'* && "$REVISION" == "\u0024{FAIL_REVISION:-}" ]]; then exit 1; fi
`, { mode: 0o755 });
  return { root, release, run(extra = {}) {
    return spawnSync('bash', [script], { cwd: release, env: { ...process.env, TCTE_ROOT: root, PATH: `${root}/bin:${process.env.PATH}`, ...extra }, encoding: 'utf8', timeout: 10000 });
  } };
}
test('deployment backs up before replacing app and promotes current only after health checks', () => {
  const f = fixture();
  try {
    assert.equal(f.run().status, 0);
    assert.equal(readlinkSync(join(f.root, 'current')), f.release);
    assert.equal(readlinkSync(join(f.root, 'previous')), join(f.root, 'releases/old'));
    const log = readFileSync(join(f.root, 'docker.log'), 'utf8');
    assert.ok(log.indexOf('pg_dump') < log.indexOf('up -d --no-build'));
    assert.equal(readdirSync(join(f.root, 'backups')).length, 1);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});
test('failed backup blocks app rollout', () => {
  const f = fixture();
  try {
    assert.notEqual(f.run({ FAIL_BACKUP: '1' }).status, 0);
    assert.equal(readlinkSync(join(f.root, 'current')), join(f.root, 'releases/old'));
    assert.ok(!readFileSync(join(f.root, 'docker.log'), 'utf8').includes('up -d --no-build'));
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});
test('failed health check attempts old app and keeps deployment failed', () => {
  const f = fixture();
  try {
    assert.notEqual(f.run({ FAIL_REVISION: revision }).status, 0);
    assert.equal(readlinkSync(join(f.root, 'current')), join(f.root, 'releases/old'));
    assert.ok(readFileSync(join(f.root, 'docker.log'), 'utf8').includes(`${old} compose`));
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});
test('artifact checksum mismatch prevents Docker operations', () => {
  const f = fixture();
  try {
    writeFileSync(join(f.release, 'images.tar.gz'), 'tampered');
    assert.notEqual(f.run().status, 0);
    assert.ok(!readdirSync(f.root).includes('docker.log'));
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});
