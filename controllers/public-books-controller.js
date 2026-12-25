const PublicBook = require('../models/public-book-model');

exports.list = async (req, res, next) => {
  try {
    const books = await PublicBook.find()
      .select('title contributors category sourcePage coverMetadataReference')
      .sort({ title: 1, _id: 1 })
      .lean();

    res.set('Cache-Control', 'no-store');
    return res.json({ success: true, books });
  }
  catch (error) {
    return next(error);
  }
};
