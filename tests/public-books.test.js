const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'public-books-test-secret';
const User = require('../models/user-model');
const PublicBook = require('../models/public-book-model');

const users = ['admin', 'owner', 'user'].map((role) => new User({ role, status: 'active' }));
const inactive = new User({ role: 'user', status: 'inactive' });
const accounts = new Map([...users, inactive].map((user) => [String(user._id), user]));
User.findById = async (id) => accounts.get(String(id)) || null;

const sample = {
  _id: 'book-1',
  title: 'Example book',
  contributors: ['Example Author'],
  category: 'science',
  sourcePage: 'https://www.gutenberg.org/ebooks/1',
  coverMetadataReference: 'https://www.gutenberg.org/cache/epub/1/cover.jpg',
  sourceRecord: { privateToSelection: 'not in list response' },
};
let failQuery = false;
PublicBook.find = () => ({
  select(fields) {
    assert.equal(fields, 'title contributors category sourcePage coverMetadataReference');
    return {
      sort(order) {
        assert.deepEqual(order, { title: 1, _id: 1 });
        return {
          async lean() {
            if (failQuery) throw new Error('Database unavailable');
            const { sourceRecord, ...book } = sample;
            return [book];
          },
        };
      },
    };
  },
});

const app = require('../index');
const server = app.listen(0);
after(() => server.close());

function token(user, options = {}) {
  return jwt.sign({}, process.env.JWT_SECRET, { subject: String(user._id), expiresIn: '3h', ...options });
}

async function request(method = 'GET', bearer) {
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/public-books`, {
    method,
    headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
  });
  return { status: response.status, headers: response.headers, body: await response.json() };
}

test('public books are read-only and available to every active role', async () => {
  for (const user of users) {
    const result = await request('GET', token(user));
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('cache-control'), 'no-store');
    assert.equal(result.body.success, true);
    assert.equal(result.body.books[0].title, sample.title);
    assert.equal(result.body.books[0].sourceRecord, undefined);
  }
  assert.equal((await request('GET')).status, 401);
  assert.equal((await request('GET', 'invalid')).status, 401);
  assert.equal((await request('GET', token(users[0], { expiresIn: -1 }))).status, 401);
  assert.equal((await request('GET', token(inactive))).status, 401);
  assert.equal((await request('POST', token(users[0]))).status, 404);

  failQuery = true;
  const failure = await request('GET', token(users[0]));
  assert.equal(failure.status, 500);
  assert.equal(failure.body.message, 'Internal server error');
});
