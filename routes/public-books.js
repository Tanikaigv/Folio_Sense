const express = require('express');
const auth = require('../middleware/auth');
const publicBooks = require('../controllers/public-books-controller');

const router = express.Router();

router.get('/', auth, publicBooks.list);

module.exports = router;
