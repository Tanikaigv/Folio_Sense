const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
process.env.JWT_SECRET = 'account-management-test-secret';
const User = require('../models/user-model');
const app = require('../index');
const admin = new User({
  name: 'Admin',
  email: 'admin@example.com',
  password: 'hash',
  mobile_no: '1',
  address: 'Street',
  role: 'admin',
});
const user = new User({
  name: 'User',
  email: 'user@example.com',
  password: 'hash',
  mobile_no: '2',
  address: 'Street',
});
const users = new Map([
  [String(admin._id), admin],
  [String(user._id), user],
]);
User.findById = async (id) => users.get(String(id)) || null;
User.find = async () => [...users.values()];
User.findByIdAndUpdate = async (id, update) => {
  const target = users.get(String(id));
  if (!target) return null;
  Object.assign(target, update.$set);
  await target.validate();
  return target;
};
User.findByIdAndDelete = async (id) => {
  const target = users.get(String(id));
  users.delete(String(id));
  return target || null;
};
const server = app.listen(0);
after(() => server.close());
const token = (account) =>
  jwt.sign({}, process.env.JWT_SECRET, { subject: String(account._id), expiresIn: '3h' });
async function call(path, method = 'GET', body, bearer) {
  const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json() };
}
test('profile and admin user routes', async (t) => {
  const userToken = token(user),
    adminToken = token(admin),
    target = String(user._id);
  await t.test('profile updates require login and allow only profile fields', async () => {
    assert.equal((await call('/api/auth/me', 'PATCH', { name: 'New' })).status, 401);
    for (const field of ['role', 'status', 'password', 'email'])
      assert.equal(
        (await call('/api/auth/me', 'PATCH', { [field]: 'admin' }, userToken)).status,
        400,
      );
    const result = await call(
      '/api/auth/me',
      'PATCH',
      { name: ' New ', mobile_no: '123', address: 'New address' },
      userToken,
    );
    assert.equal(result.status, 200);
    assert.equal(result.body.user.name, 'New');
    assert.equal(result.body.user.password, undefined);
    assert.equal((await call('/api/auth/me', 'PATCH', { mobile_no: 123 }, userToken)).status, 400);
  });
  await t.test('admin access is required for every user route', async () => {
    for (const [method, path, body] of [
      ['GET', '/admin/users'],
      ['GET', `/admin/users/${target}`],
      ['PATCH', `/admin/users/${target}`, { name: 'X' }],
      ['DELETE', `/admin/users/${target}`],
    ]) {
      assert.equal((await call(path, method, body)).status, 401);
      assert.equal((await call(path, method, body, userToken)).status, 403);
    }
  });
  await t.test('admin can list, read, update and delete users', async () => {
    let result = await call('/admin/users', 'GET', undefined, adminToken);
    assert.equal(result.status, 200);
    assert.equal(result.body.users.length, 2);
    assert.equal(result.body.users[0].password, undefined);
    assert.equal((await call(`/admin/users/${target}`, 'GET', undefined, adminToken)).status, 200);
    assert.equal(
      (await call(`/admin/users/${target}`, 'PATCH', { role: 'superadmin' }, adminToken)).status,
      400,
    );
    assert.equal(
      (await call(`/admin/users/${target}`, 'PATCH', { status: 'unknown' }, adminToken)).status,
      400,
    );
    assert.equal(
      (await call(`/admin/users/${target}`, 'PATCH', { password: 'unsafe' }, adminToken)).status,
      400,
    );
    result = await call(
      `/admin/users/${target}`,
      'PATCH',
      { role: 'owner', status: 'inactive' },
      adminToken,
    );
    assert.equal(result.status, 200);
    assert.equal(result.body.user.role, 'owner');
    assert.equal(result.body.user.status, 'inactive');
    assert.equal((await call('/api/auth/me', 'GET', undefined, userToken)).status, 401);
    result = await call(
      `/admin/users/${target}`,
      'PATCH',
      { role: 'user', status: 'active' },
      adminToken,
    );
    assert.equal(result.status, 200);
    result = await call(`/admin/users/${target}`, 'PATCH', { address: 'Another' }, adminToken);
    assert.equal(result.status, 200);
    assert.equal(result.body.user.address, 'Another');
    assert.equal((await call('/admin/users/not-an-id', 'GET', undefined, adminToken)).status, 400);
    const missing = new mongoose.Types.ObjectId();
    assert.equal(
      (await call(`/admin/users/${missing}`, 'DELETE', undefined, adminToken)).status,
      404,
    );
    assert.equal(
      (await call(`/admin/users/${target}`, 'DELETE', undefined, adminToken)).status,
      200,
    );
    assert.equal((await call('/api/auth/me', 'GET', undefined, userToken)).status, 401);
  });
});
