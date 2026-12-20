const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
process.env.JWT_SECRET = 'organization-creation-test';
const User = require('../models/user-model');
const Organization = require('../models/organization-model');
const owner = new User({ name: 'Owner', email: 'owner@test.com', password: 'hash', mobile_no: '1', address: 'A', role: 'owner' });
const member = new User({ name: 'User', email: 'user@test.com', password: 'hash', mobile_no: '2', address: 'A' });
const users = new Map([[String(owner._id), owner], [String(member._id), member]]);
const organizations = [];
User.findById = async (id) => users.get(String(id)) || null;
Organization.create = async (values) => {
  const organization = new Organization(values[0]);
  await organization.validate();
  organizations.push(organization);
  return [organization];
};
User.updateOne = async (query, update) => {
  const user = users.get(String(query._id));
  if (!user || user.role !== query.role || user.status !== query.status) return { matchedCount: 0 };
  user.org_id.push(update.$addToSet.org_id);
  return { matchedCount: 1 };
};
mongoose.startSession = async () => ({ withTransaction: async (fn) => fn(), endSession: async () => {} });
const app = require('../index');
const server = app.listen(0);
after(() => server.close());
async function create(user, body) {
  const token = user && jwt.sign({}, process.env.JWT_SECRET, { subject: String(user._id), expiresIn: '1h' });
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/organizations`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}
test('only an active owner can create an organization', async () => {
  const body = { org_name: 'Library', org_details: 'Community library', address: 'Street', contact_no: '123' };
  assert.equal((await create(null, body)).status, 401);
  assert.equal((await create(member, body)).status, 403);
  assert.equal((await create(owner, { ...body, owner_id: String(member._id) })).status, 400);
  assert.equal((await create(owner, { ...body, org_name: '' })).status, 400);
  const response = await create(owner, body);
  assert.equal(response.status, 201);
  assert.equal(response.body.organization.owner_id, String(owner._id));
  assert.equal(String(owner.org_id[0]), response.body.organization._id);
  assert.equal(organizations.length, 1);
});
