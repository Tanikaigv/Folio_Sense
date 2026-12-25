require('dotenv').config();
const path = require('path');
const { spawn } = require('child_process');
const mongoose = require('mongoose');
const PublicBook = require('../models/public-book-model');
const { readSelection } = require('./public-book-selection');

async function main() {
  const args = process.argv.slice(2);
  let knownIds = [];
  if (!args.includes('--help')) {
    if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required');
    await readSelection();
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
    knownIds = (await PublicBook.find({ source: 'project-gutenberg' }).select('sourceId').lean()).map((book) => book.sourceId);
    await mongoose.disconnect();
  }
  const executable = process.env.PYTHON || 'python';
  const script = path.join(__dirname, 'discover_public_books.py');
  const child = spawn(executable, [script, ...args], { stdio: ['pipe', 'inherit', 'inherit'] });
  child.stdin.on('error', () => {});
  child.stdin.end(JSON.stringify(knownIds));
  const code = await new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (result) => resolve(result));
  });
  if (code !== 0) process.exitCode = code || 1;
}

main().catch((error) => {
  console.error('Public-book discovery failed:', error.message);
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
