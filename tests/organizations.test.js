const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
process.env.JWT_SECRET = 'organization-tests';
const User = require('../models/user-model');
const Organization = require('../models/organization-model');
const OrgRequest = require('../models/org-request-model');
const owner = new User({
  name: 'Owner',
  email: 'owner@example.com',
  password: 'hash',
  mobile_no: '1',
  address: 'x',
  role: 'owner',
});
const other = new User({
  name: 'Other',
  email: 'other@example.com',
  password: 'hash',
  mobile_no: '2',
  address: 'x',
  role: 'owner',
});
const member = new User({
  name: 'Member',
  email: 'member@example.com',
  password: 'hash',
  mobile_no: '3',
  address: 'x',
});
const org = new Organization({
  org_name: 'One',
  org_details: 'details',
  address: 'x',
  contact_no: '1',
  owner_id: owner._id,
});
owner.org_id.push(org._id);
member.org_id.push(org._id);
const users = new Map([owner, other, member].map((u) => [String(u._id), u]));
User.findById = async (id) => users.get(String(id)) || null;
Organization.findById = async (id) => (String(org._id) === String(id) ? org : null);
OrgRequest.find = () => ({ sort: async () => [] });
const app = require('../index');
const server = app.listen(0);
after(() => server.close());
const token = (user) =>
  jwt.sign({}, process.env.JWT_SECRET, { subject: String(user._id), expiresIn: '3h' });
async function call(path, user) {
  const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    headers: user ? { authorization: `Bearer ${token(user)}` } : {},
  });
  return response.status;
}
test('organization resources are scoped to owner or member', async () => {
  const base = `/api/organizations/${org._id}`;
  assert.equal(await call(base + '/requests'), 401);
  assert.equal(await call(base + '/requests', other), 403);
  assert.equal(await call(base + '/requests', member), 403);
  assert.equal(await call(base + '/requests', owner), 200);
  assert.equal(await call(base + '/members', member), 403);
});
