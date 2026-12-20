const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
process.env.JWT_SECRET = 'test-signin-request-secret';
const User = require('../models/user-model');
const SigninRequest = require('../models/signin-request-model');
const OrgRequest = require('../models/org-request-model');
OrgRequest.exists = async () => false;
const Organization = require('../models/organization-model');
Organization.create = async (items) => [{ _id: new mongoose.Types.ObjectId(), ...items[0] }];
User.updateOne = async (query, update) => {
  const user = users.get(String(query._id));
  if (user) user.org_id.push(update.$addToSet.org_id);
  return { matchedCount: user ? 1 : 0 };
};
const app = require('../index');
const users = new Map();
const requests = new Map();
const admin = new User({
  name: 'Admin',
  email: 'admin@example.com',
  password: 'hash',
  mobile_no: '1',
  address: 'Library',
  role: 'admin',
});
const regular = new User({
  name: 'User',
  email: 'user@example.com',
  password: 'hash',
  mobile_no: '1',
  address: 'Library',
});
users.set(String(admin._id), admin);
users.set(String(regular._id), regular);
User.findById = async (id) => users.get(String(id)) || null;
User.findOne = ({ email }) => ({
  select: async () => [...users.values()].find((u) => u.email === email) || null,
});
User.exists = ({ email }) => {
  const found = [...users.values()].some((u) => u.email === email);
  return { then: (resolve) => resolve(found), session: async () => found };
};
User.create = async (data) => {
  const create = async (fields) => {
    const user = new User(fields);
    await user.validate();
    users.set(String(user._id), user);
    return user;
  };
  return Array.isArray(data) ? Promise.all(data.map(create)) : create(data);
};
SigninRequest.exists = async ({ email }) =>
  [...requests.values()].some((r) => r.email === email && r.status === 'Pending');
SigninRequest.create = async (data) => {
  const request = new SigninRequest(data);
  await request.validate();
  requests.set(String(request._id), request);
  return request;
};
SigninRequest.find = () => ({
  sort: async () => [...requests.values()].filter((r) => r.status === 'Pending'),
});
SigninRequest.findOneAndUpdate = (query, update) => {
  const run = async () => {
    const request = requests.get(String(query._id));
    if (!request || request.status !== query.status) return null;
    request.status = update.$set.status;
    if (update.$unset) request.password = undefined;
    return request;
  };
  return { select: run, then: (resolve, reject) => run().then(resolve, reject) };
};
SigninRequest.updateOne = async ({ _id }) => {
  requests.get(String(_id)).password = undefined;
};
mongoose.startSession = async () => ({
  withTransaction: async (fn) => fn(),
  endSession: async () => {},
});
const server = app.listen(0);
after(() => server.close());
const token = (user) =>
  jwt.sign({}, process.env.JWT_SECRET, { subject: String(user._id), expiresIn: '3h' });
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
test('privileged signup and admin approval', async (t) => {
  const data = {
    name: 'Owner Name',
    email: 'OWNER@example.com',
    password: 'password123',
    mobile_no: '12345',
    address: 'Street',
    preferred_role: 'owner',
    organization: {
      org_name: 'Library',
      org_details: 'Community library',
      address: 'Street',
      contact_no: '12345',
    },
  };
  let id;
  await t.test(
    'rejects invalid preferred roles and creates a hidden-hash pending request without a token',
    async () => {
      for (const role of ['user', '', null, 'ADMIN'])
        assert.equal(
          (await call('/api/auth/signup', 'POST', { ...data, preferred_role: role })).status,
          400,
        );
      const result = await call('/api/auth/signup', 'POST', data);
      assert.equal(result.status, 201);
      assert.equal(result.body.token, undefined);
      assert.equal(result.body.user, undefined);
      assert.equal(result.body.request.status, 'Pending');
      assert.equal(result.body.request.requested_role, 'owner');
      assert.equal(result.body.request.password, undefined);
      id = result.body.request._id;
      assert.notEqual(requests.get(id).password, data.password);
      assert.equal(
        (await call('/api/auth/login', 'POST', { email: data.email, password: data.password }))
          .status,
        401,
      );
      assert.equal((await call('/api/auth/signup', 'POST', data)).status, 409);
    },
  );
  await t.test('only admins can list or approve requests', async () => {
    assert.equal((await call('/api/signin-requests')).status, 401);
    assert.equal(
      (await call('/api/signin-requests', 'GET', undefined, token(regular))).status,
      403,
    );
    assert.equal(
      (
        await call(
          '/api/signin-requests/decision',
          'PATCH',
          { user_id: id, decision: 'approved' },
          token(regular),
        )
      ).status,
      403,
    );
    const result = await call('/api/signin-requests', 'GET', undefined, token(admin));
    assert.equal(result.status, 200);
    assert.equal(result.body.requests.length, 1);
    assert.equal(result.body.requests[0].password, undefined);
    assert.equal(
      (
        await call(
          '/api/signin-requests/decision',
          'PATCH',
          { user_id: 'invalid', decision: 'approved' },
          token(admin),
        )
      ).status,
      400,
    );
  });
  await t.test('approval creates active requested role and allows login', async () => {
    const result = await call(
      '/api/signin-requests/decision',
      'PATCH',
      { user_id: id, decision: 'approved' },
      token(admin),
    );
    assert.equal(result.status, 200);
    assert.equal(result.body.user.role, 'owner');
    assert.equal(result.body.user.status, 'active');
    assert.equal(result.body.user.password, undefined);
    assert.equal(requests.get(id).status, 'Accepted');
    assert.equal(requests.get(id).password, undefined);
    assert.equal(
      (
        await call(
          '/api/signin-requests/decision',
          'PATCH',
          { user_id: id, decision: 'approved' },
          token(admin),
        )
      ).status,
      404,
    );
    const login = await call('/api/auth/login', 'POST', {
      email: data.email,
      password: data.password,
    });
    assert.equal(login.status, 200);
    assert.ok(login.body.token);
  });
  await t.test('admin role requests are accepted as pending too', async () => {
    const result = await call('/api/auth/signup', 'POST', {
      ...data,
      organization: undefined,
      email: 'second@example.com',
      preferred_role: 'admin',
    });
    assert.equal(result.status, 201);
    assert.equal(result.body.request.requested_role, 'admin');
    assert.equal(result.body.token, undefined);
    const deniedId = result.body.request._id;
    assert.equal(
      (
        await call(
          '/api/signin-requests/decision',
          'PATCH',
          { user_id: deniedId, decision: 'maybe' },
          token(admin),
        )
      ).status,
      400,
    );
    const denied = await call(
      '/api/signin-requests/decision',
      'PATCH',
      { user_id: deniedId, decision: 'rejected' },
      token(admin),
    );
    assert.equal(denied.status, 200);
    assert.equal(denied.body.request.status, 'Rejected');
    assert.equal(requests.get(deniedId).password, undefined);
    assert.equal(
      (
        await call('/api/auth/login', 'POST', {
          email: 'second@example.com',
          password: data.password,
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await call(
          '/api/signin-requests/decision',
          'PATCH',
          { user_id: deniedId, decision: 'approved' },
          token(admin),
        )
      ).status,
      404,
    );
  });
});
