import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {migrationChecksumsMatch} from '../scripts/migration-checksums.mjs';

const digest = contents => createHash('sha256').update(contents).digest('hex');
const windowsLines = [
 ['002_internal_efforts.sql', [9, 10]],
 ['003_other_efforts.sql', [5]],
 ['004_portal_configuration.sql', [23]],
 ['006_flexible_effort.sql', [16]],
 ['012_leave_type_policies.sql', [39]],
];

for (const [name, historicallyCRLF] of windowsLines) {
 test(name + ' accepts only the known pair of historical file digests', () => {
  const sql = readFileSync(new URL('../database/migrations/' + name, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const oldCopy = sql.split('\n').map((line, i) => historicallyCRLF.includes(i + 1) ? line + '\r' : line).join('\n');
  const git = digest(sql), windows = digest(oldCopy), modified = digest(sql + '-- changed\n');
  assert.notEqual(git, windows);
  for (const actual of [git, windows]) {
   for (const stored of [git, windows]) assert.equal(migrationChecksumsMatch(name, actual, stored), true);
   assert.equal(migrationChecksumsMatch(name, actual, modified), false);
   assert.equal(migrationChecksumsMatch(name, modified, actual), false);
   assert.equal(migrationChecksumsMatch(name, actual, 'corrupt'), false);
   assert.equal(migrationChecksumsMatch(name, actual, digest(sql.replaceAll('\n', '\r\n'))), false);
  }
  assert.equal(migrationChecksumsMatch(name, modified, modified), false);
  for (const [other] of windowsLines.filter(([file]) => file !== name)) {
   assert.equal(migrationChecksumsMatch(other, git, windows), false);
  }
  assert.equal(migrationChecksumsMatch('099_other.sql', git, windows), false);
 });
}

test('other migrations still require identical file and ledger hashes', () => {
 const actual = digest('SELECT 1;\n');
 assert.equal(migrationChecksumsMatch('024_audit_retention_switch.sql', actual, actual), true);
 assert.equal(migrationChecksumsMatch('024_audit_retention_switch.sql', actual, digest('SELECT 2;\n')), false);
});
