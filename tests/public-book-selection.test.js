const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { readSelection, SELECTION_PATH } = require('../scripts/public-book-selection');

test('existing Gutenberg selection preserves book fields and categories', async () => {
  const source = JSON.parse(await fs.readFile(SELECTION_PATH, 'utf8'));
  const books = await readSelection();
  assert.equal(books.length, Object.values(source.categories).reduce((sum, group) => sum + group.length, 0));
  const sample = source.categories['personal-development'][0];
  const book = books.find((item) => item.sourceId === sample.sourceId);
  assert.equal(book.category, 'personal-development');
  assert.equal(book.source, 'project-gutenberg');
  assert.deepEqual(book.sourceRecord, sample);
  assert.equal(book.coverReuseRights, 'unverified');
});

test('selection validation rejects duplicate IDs and invalid source URLs', async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'foliosense-selection-test-'));
  const selection = path.join(folder, 'selection.json');
  const record = { sourceId: '42', title: 'Example', language: 'en', sourcePage: 'https://www.gutenberg.org/ebooks/42' };
  try {
    await fs.writeFile(selection, JSON.stringify({ categories: { technology: [record], science: [record] } }));
    await assert.rejects(readSelection(selection), /duplicate/);
    await fs.writeFile(selection, JSON.stringify({ categories: { technology: [{ ...record, sourcePage: 'https://example.com/' }] } }));
    await assert.rejects(readSelection(selection), /sourcePage/);
  } finally {
    await fs.rm(folder, { recursive: true, force: true });
  }
});

test('import operations use stable source keys and preserve the original data', async () => {
  const { buildOperations } = require('../scripts/import-public-books');
  const books = await readSelection();
  const operations = buildOperations(books);
  assert.equal(operations.length, books.length);
  const first = operations[0].updateOne;
  assert.deepEqual(first.filter, { source: 'project-gutenberg', sourceId: books[0].sourceId });
  assert.equal(first.upsert, true);
  assert.equal(first.update.$set._id, undefined);
  assert.deepEqual(first.update.$set.sourceRecord, books[0].sourceRecord);
});
