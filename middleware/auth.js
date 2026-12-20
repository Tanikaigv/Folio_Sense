const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../models/user-model');

module.exports = async (req, res, next) => {
  const match = /^Bearer ([^\s]+)$/i.exec(req.get('authorization') || '');
  if (!match)
    return res
      .status(401)
      .json({ success: false, message: 'Authentication required. Please Login' });
  let payload;
  try {
    payload = jwt.verify(match[1], process.env.JWT_SECRET, { algorithms: ['HS256'] });
  }
  catch (_) {
    return res.status(401).json({ success: false, message: 'Invalid or expired token' });
  }
  if (
    typeof payload.sub !== 'string' ||
    !mongoose.isValidObjectId(payload.sub) ||
    !Number.isInteger(payload.exp)
  ) {
    return res.status(401).json({ success: false, message: 'Invalid or expired token' });
  }
  try {
    const user = await User.findById(payload.sub);
    if (!user || user.status !== 'active')
      return res.status(401).json({ success: false, message: 'Invalid or expired token' });
    req.user = user;
    return next();
  }
  catch (error) {
    return next(error);
  }
};
