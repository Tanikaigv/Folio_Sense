const fs = require('fs/promises');
const path = require('path');
const PublicBook = require('../models/public-book-model');

const SELECTION_PATH = path.resolve(__dirname, '..', 'research', 'public-books', 'gutenberg-candidates.json');
const CATEGORIES = ['technology', 'history', 'finance-economics', 'personal-development', 'science'];

async function readSelection(filePath = SELECTION_PATH) {
  const document = JSON.parse(await fs.readFile(filePath, 'utf8'));
  if (!document || typeof document.categories !== 'object' || Array.isArray(document.categories)) {
    throw new Error('Selection must contain a categories object');
  }
  const books = [];
  const seen = new Set();
  for (const [category, records] of Object.entries(document.categories)) {
    if (!CATEGORIES.includes(category) || !Array.isArray(records)) throw new Error(`Invalid category or book list: ${category}`);
    for (const record of records) {
      if (!record || typeof record !== 'object' || Array.isArray(record)) throw new Error(`Invalid record in ${category}`);
      const sourceId = String(record.sourceId || '');
      if (!/^\d+$/.test(sourceId) || seen.has(sourceId)) throw new Error(`Invalid or duplicate Gutenberg sourceId: ${sourceId}`);
      seen.add(sourceId);
      const sourcePage = `https://www.gutenberg.org/ebooks/${sourceId}`;
      if (record.sourcePage !== sourcePage) throw new Error(`Unexpected sourcePage for ${sourceId}`);
      const book = new PublicBook({ ...record, source: 'project-gutenberg', sourceId, sourcePage, category, sourceRecord: record });
      await book.validate();
      books.push(book.toObject({ versionKey: false, getters: false, transform: false }));
    }
  }
  if (!books.length) throw new Error('No books found in categories');
  return books;
}

module.exports = { readSelection, SELECTION_PATH, CATEGORIES };
