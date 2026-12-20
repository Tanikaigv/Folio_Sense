const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
process.env.JWT_SECRET = 'org-signup-test-secret';
const User = require('../models/user-model');
const Organization = require('../models/organization-model');
const OrgRequest = require('../models/org-request-model');
const SigninRequest = require('../models/signin-request-model');
const owner = new User({
  name: 'Owner',
  email: 'owner@test.com',
  password: 'hash',
  mobile_no: '1',
  address: 'A',
  role: 'owner',
});
const org = new Organization({
  org_name: 'Library',
  org_details: 'Details',
  address: 'A',
  contact_no: '1',
  owner_id: owner._id,
});
const users = new Map([[String(owner._id), owner]]);
const requests = new Map();
User.findById = async (id) => users.get(String(id)) || null;
User.findOne = ({ email }) => ({
  select: async () => [...users.values()].find((user) => user.email === email) || null,
});
User.exists = ({ email }) => {
  const found = [...users.values()].some((user) => user.email === email);
  return { then: (resolve) => resolve(found), session: async () => found };
};
User.create = async (data) => {
  const save = async (item) => {
    const user = new User(item);
    await user.validate();
    users.set(String(user._id), user);
    return user;
  };
  return Array.isArray(data) ? Promise.all(data.map(save)) : save(data);
};
User.updateOne = async (query, update) => {
  const user = users.get(String(query._id));
  if (!user) return { matchedCount: 0 };
  user.org_id.push(update.$addToSet.org_id);
  return { matchedCount: 1 };
};
SigninRequest.exists = async () => false;
Organization.findById = async (id) => (String(id) === String(org._id) ? org : null);
OrgRequest.exists = async ({ email, status }) =>
  [...requests.values()].some((r) => r.email === email && r.status === status);
OrgRequest.create = async (data) => {
  const request = new OrgRequest(data);
  await request.validate();
  requests.set(String(request._id), request);
  return request;
};
OrgRequest.findOneAndUpdate = (query, update) => ({
  select: async () => {
    const request = requests.get(String(query._id));
    if (
      !request ||
      String(request.org_id) !== String(query.org_id) ||
      String(request.owner_id) !== String(query.owner_id) ||
      request.status !== query.status
    )
      return null;
    request.status = update.$set.status;
    return request;
  },
});
OrgRequest.updateOne = async ({ _id }) => {
  requests.get(String(_id)).password = undefined;
};
mongoose.startSession = async () => ({
  withTransaction: async (fn) => fn(),
  endSession: async () => {},
});
const app = require('../index');
const server = app.listen(0);
after(() => server.close());
const token = jwt.sign({}, process.env.JWT_SECRET, { subject: String(owner._id), expiresIn: '1h' });
async function call(path, method, body, bearer) {
  const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
    },
    body: JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
test('organization signup is pending until its owner approves', async () => {
  const data = {
    name: 'Applicant',
    email: 'applicant@test.com',
    password: 'password123',
    mobile_no: '123',
    address: 'A',
    org_id: String(org._id),
  };
  let result = await call('/api/auth/signup', 'POST', data);
  assert.equal(result.status, 201);
  assert.equal(result.data.token, undefined);
  assert.equal(result.data.request.password, undefined);
  assert.equal(users.size, 1);
  const requestId = result.data.request._id;
  assert.equal(
    (await call('/api/auth/login', 'POST', { email: data.email, password: data.password })).status,
    401,
  );
  result = await call(
    `/api/organizations/${org._id}/requests/${requestId}`,
    'PATCH',
    { decision: 'approved' },
    token,
  );
  assert.equal(result.status, 200);
  const user = [...users.values()].find((item) => item.email === data.email);
  assert.equal(user.role, 'user');
  assert.equal(String(user.org_id[0]), String(org._id));
  assert.equal(requests.get(requestId).status, 'Accepted');
  assert.equal(requests.get(requestId).password, undefined);
  assert.equal(
    (await call('/api/auth/login', 'POST', { email: data.email, password: data.password })).status,
    200,
  );
  assert.equal(
    (
      await call(
        `/api/organizations/${org._id}/requests/${requestId}`,
        'PATCH',
        { decision: 'approved' },
        token,
      )
    ).status,
    404,
  );
});
