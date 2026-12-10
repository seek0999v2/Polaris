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
