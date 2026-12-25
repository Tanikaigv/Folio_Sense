const mongoose = require('mongoose');

const publicBookSchema = new mongoose.Schema({
  source: { type: String, required: true, trim: true },
  sourceId: { type: String, required: true, trim: true, match: /^\d+$/ },
  title: { type: String, required: true, trim: true },
  contributors: { type: [String], default: [] },
  subjects: { type: [String], default: [] },
  bookshelves: { type: [String], default: [] },
  language: { type: String, required: true, enum: ['en'] },
  gutenbergReleaseDate: { type: String },
  sourcePage: { type: String, required: true },
  category: { type: String, required: true, enum: ['technology', 'history', 'finance-economics', 'personal-development', 'science'] },
  coverMetadataReference: String,
  coverStatus: String,
  coverCheck: mongoose.Schema.Types.Mixed,
  ebookRightsStatement: String,
  coverReuseRights: String,
  categoryRelevance: String,
  metadataDownloads: Number,
  textCheck: mongoose.Schema.Types.Mixed,
  sourceRecord: { type: mongoose.Schema.Types.Mixed, required: true }
}, { timestamps: true, collection: 'publicBooks' });

publicBookSchema.index({ source: 1, sourceId: 1 }, { unique: true });
publicBookSchema.index({ category: 1 });
module.exports = mongoose.model('PublicBook', publicBookSchema);
