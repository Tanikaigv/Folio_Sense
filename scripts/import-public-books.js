require('dotenv').config();
const mongoose = require('mongoose');
const PublicBook = require('../models/public-book-model');
const { readSelection } = require('./public-book-selection');

function buildOperations(books) {
  return books.map((book) => {
    const { _id, ...fields } = book;
    return {
      updateOne: {
        filter: { source: fields.source, sourceId: fields.sourceId },
        update: { $set: fields },
        upsert: true,
      },
    };
  });
}

async function main() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required');
  // Validate the entire local selection before connecting or writing.
  const books = await readSelection();
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  await PublicBook.init();
  const result = await PublicBook.bulkWrite(buildOperations(books), { ordered: false });
  console.log(`Processed ${books.length} books: inserted ${result.upsertedCount}, matched ${result.matchedCount}, modified ${result.modifiedCount}.`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error('Public-book import failed:', error.message);
    process.exitCode = 1;
  }).finally(() => mongoose.disconnect());
}

module.exports = { buildOperations };
