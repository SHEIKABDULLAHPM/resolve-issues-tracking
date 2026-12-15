const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const { startTestDb, stopTestDb, resetDb } = require('./helpers/setup');

let User;
let seedAdmin;

before(async () => {
  await startTestDb();
  User = require('../src/models/user.model');
  ({ seedAdmin } = require('../src/scripts/seedAdmin'));
});

after(async () => { await stopTestDb(); });
beforeEach(async () => { await resetDb(); });

test('seed: creates ADMIN with hashed (not plaintext) password', async () => {
  const result = await seedAdmin({
    username: 'rootadmin', email: 'admin@example.com', password: 'adminsecret1',
  });
  assert.equal(result.created, true);
  assert.equal(result.user.role, 'ADMIN');

  const stored = await User.findOne({ email: 'admin@example.com' }).select('+password');
  assert.ok(stored);
  assert.notEqual(stored.password, 'adminsecret1');
  assert.match(stored.password, /^\$2[aby]\$/);
  assert.equal(await stored.comparePassword('adminsecret1'), true);
});

test('seed: second run is idempotent — no duplicate, password not overwritten', async () => {
  await seedAdmin({ username: 'rootadmin', email: 'admin@example.com', password: 'adminsecret1' });
  const hashBefore = (await User.findOne({ email: 'admin@example.com' }).select('+password')).password;

  const again = await seedAdmin({
    username: 'rootadmin', email: 'admin@example.com', password: 'different-pass-99',
  });
  assert.equal(again.created, false);
  assert.equal(await User.countDocuments({ email: 'admin@example.com' }), 1);

  const stored = await User.findOne({ email: 'admin@example.com' }).select('+password');
  assert.equal(stored.password, hashBefore, 'existing password must be untouched');
  assert.equal(await stored.comparePassword('adminsecret1'), true);
  assert.equal(await stored.comparePassword('different-pass-99'), false);
});

test('seed: existing USER is promoted to ADMIN without password change', async () => {
  const plain = await User.create({
    username: 'carol', email: 'carol@example.com', password: 'carolsecret1', role: 'USER',
  });
  const hashBefore = (await User.findById(plain._id).select('+password')).password;

  const result = await seedAdmin({
    username: 'carol', email: 'carol@example.com', password: 'adminsecret1',
  });
  assert.equal(result.created, false);
  assert.equal(result.promoted, true);
  assert.equal(result.user.role, 'ADMIN');

  const stored = await User.findOne({ email: 'carol@example.com' }).select('+password');
  assert.equal(stored.password, hashBefore);
});

test('seed: missing/short credentials are rejected (env-only guard)', async () => {
  await assert.rejects(
    () => seedAdmin({ username: 'x1', email: 'x@example.com', password: 'short' }),
    /at least 8 characters/
  );
  await assert.rejects(
    () => seedAdmin({ username: '', email: '', password: '' }),
    /missing required/
  );
  await assert.rejects(
    () => seedAdmin({ username: 'validuser', email: 'nope', password: 'longenough1' }),
    /valid email/
  );
  assert.equal(await User.countDocuments(), 0, 'rejected seeds must not persist users');
});
