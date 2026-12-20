const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
process.env.JWT_SECRET = 'test-secret-used-only-in-tests';
const User = require('../models/user-model');
const SigninRequest = require('../models/signin-request-model');
const OrgRequest = require('../models/org-request-model');
OrgRequest.exists = async () => false;
SigninRequest.exists = async () => false;
const app = require('../index');
const users = new Map();
User.exists = async ({ email }) => [...users.values()].some((user) => user.email === email);
User.create = async (data) => {
  const user = new User(data);
  await user.validate();
  users.set(String(user._id), user);
  return user;
};
User.findOne = ({ email }) => ({
  select: async () => [...users.values()].find((user) => user.email === email) || null,
});
User.findById = async (id) => users.get(String(id)) || null;
const server = app.listen(0);
after(() => server.close());
async function request(path, method = 'GET', body, token) {
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json() };
}
test('signup, login and JWT verification', async (t) => {
  const account = {
    name: 'Alice',
    email: ' Alice@Example.com ',
    password: 'password123',
    mobile_no: '1234567890',
    address: 'Main Street',
  };
  let token;
  await t.test('validates signup and prevents role or status injection', async () => {
    for (const body of [
      { ...account, role: 'admin' },
      { ...account, status: 'active' },
      { ...account, email: 'bad' },
      { ...account, password: 'short' },
      { ...account, password: 'x'.repeat(73) },
      { ...account, mobile_no: '' },
    ]) {
      assert.equal((await request('signup', 'POST', body)).status, 400);
    }
    const result = await request('signup', 'POST', account);
    assert.equal(result.status, 201);
    token = result.body.token;
    const claims = jwt.verify(token, process.env.JWT_SECRET);
    assert.equal(claims.exp - claims.iat, 3 * 60 * 60);
    assert.equal((await request('me', 'GET', undefined, token)).status, 200);
    assert.equal(result.body.user.email, 'alice@example.com');
    assert.equal(result.body.user.role, 'user');
    assert.equal(result.body.user.status, 'active');
    assert.equal(result.body.user.password, undefined);
    assert.notEqual([...users.values()][0].password, account.password);
    assert.equal((await request('signup', 'POST', account)).status, 409);
  });
  await t.test('login validates credentials and keeps password hidden', async () => {
    assert.equal(
      (await request('login', 'POST', { email: account.email, password: 'incorrect' })).status,
      401,
    );
    assert.equal(
      (await request('login', 'POST', { email: 'missing@example.com', password: account.password }))
        .status,
      401,
    );
    const result = await request('login', 'POST', {
      email: account.email,
      password: account.password,
    });
    assert.equal(result.status, 200);
    assert.equal(result.body.user.password, undefined);
    assert.ok(result.body.token);
    const claims = jwt.verify(result.body.token, process.env.JWT_SECRET);
    assert.equal(claims.exp - claims.iat, 3 * 60 * 60);
  });
  await t.test('logout is authenticated and client-managed', async () => {
    assert.equal((await request('logout', 'POST')).status, 401);
    assert.equal((await request('logout', 'POST', undefined, token)).status, 200);
    assert.equal((await request('me', 'GET', undefined, token)).status, 200);
    assert.equal((await request('verify', 'GET', undefined, token)).status, 404);
  });
  await t.test('valid token reads the account and invalid tokens are rejected', async () => {
    const result = await request('me', 'GET', undefined, token);
    assert.equal(result.status, 200);
    assert.equal(result.body.user.email, 'alice@example.com');
    assert.equal(result.body.user.password, undefined);
    assert.equal((await request('me')).status, 401);
    assert.equal((await request('me', 'GET', undefined, 'invalid')).status, 401);
    const user = [...users.values()][0];
    const expired = jwt.sign({}, process.env.JWT_SECRET, {
      subject: String(user._id),
      expiresIn: -1,
    });
    assert.equal((await request('me', 'GET', undefined, expired)).status, 401);
    const malformed = jwt.sign({}, process.env.JWT_SECRET, {
      subject: 'invalid-id',
      expiresIn: '1h',
    });
    assert.equal((await request('me', 'GET', undefined, malformed)).status, 401);
    user.status = 'inactive';
    assert.equal((await request('me', 'GET', undefined, token)).status, 401);
    assert.equal(
      (await request('login', 'POST', { email: account.email, password: account.password })).status,
      401,
    );
    users.delete(String(user._id));
    assert.equal((await request('me', 'GET', undefined, token)).status, 401);
  });
});
