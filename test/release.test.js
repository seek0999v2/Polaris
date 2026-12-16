// New-version check: version comparison and repository parsing.
import test from 'node:test';
import assert from 'node:assert';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const stub = () => require('../src/main/release.cjs')({ app: { getVersion: () => '0.1.0' }, get: () => null, set: () => {}, send: () => {}, notify: () => {} });

test('newer(): semantic version compare, tolerant of a leading v', () => {
  const { newer } = stub();
  assert.equal(newer('0.2.0', '0.1.0'), true);
  assert.equal(newer('v1.0.0', '0.9.9'), true);
  assert.equal(newer('0.1.0', '0.1.0'), false);
  assert.equal(newer('0.1.0', '0.1.1'), false);
  assert.equal(newer('0.10.0', '0.9.0'), true);
  assert.equal(newer('1.0.0', '1.0.0-beta'), false);
});

test('repo(): package.json repository forms collapse to owner/name', () => {
  const forms = ['github:someone/polaris', 'https://github.com/someone/polaris', 'https://github.com/someone/polaris.git', 'git+https://github.com/someone/polaris.git', 'someone/polaris'];
  for (const f of forms) {
    process.env.POLARIS_RELEASE_REPO = f;
    assert.equal(stub().repo(), 'someone/polaris', f);
  }
  delete process.env.POLARIS_RELEASE_REPO;
});

test('check() refuses without a repository instead of hitting the network', async () => {
  delete process.env.POLARIS_RELEASE_REPO;
  const r = stub();
  if (r.repo()) return; // package.json already names the repository
  await assert.rejects(r.check(true), /NO_REPOSITORY/);
});

test('right after an update, the saved "newer version" from the old app is not offered again', async () => {
  // the old 0.3.15 app saved this before the installer replaced it; the new 0.3.16 app opens with it still on disk
  const saved = { release: { version: '0.3.16', newer: true, current: '0.3.15', size: 1, sha256: 'a'.repeat(64), download: 'https://polaris.fm/download/v0.3.16', checked: Date.now() } };
  const r = require('../src/main/release.cjs')({ app: { isPackaged: true, getVersion: () => '0.3.16', getPath: () => '.' }, get: (k, d) => (k in saved ? saved[k] : d), set: () => {}, send: () => {}, notify: () => {} });
  assert.equal(r.state().latest.newer, false, 'no update arrow for the version already running');
  assert.equal(r.state().latest.current, '0.3.16');
  assert.equal(r.latest().newer, false);
  // and a newer saved version is still offered
  saved.release = { ...saved.release, version: '0.3.17' };
  assert.equal(r.state().latest.newer, true);
});

test('fixes (only the last number changes) are quiet; feature updates notify', () => {
  const { isFix } = stub();
  assert.equal(isFix('0.4.1', '0.4.0'), true);
  assert.equal(isFix('0.4.0', '0.3.16'), false);
  assert.equal(isFix('1.0.0', '0.9.3'), false);
});
