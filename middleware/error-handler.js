module.exports = (error, req, res, next) => {
  if (error.type === 'entity.parse.failed')
    return res.status(400).json({ success: false, message: 'Invalid JSON' });
  if (error.type === 'entity.too.large')
    return res.status(413).json({ success: false, message: 'Request body too large' });
  if (error.code === 11000)
    return res
      .status(409)
      .json({ success: false, message: 'An account with this email already exists' });
  if (error.name === 'ValidationError')
    return res.status(400).json({ success: false, message: 'Invalid request data' });
  console.error('Request failed:', error.message);
  return res.status(500).json({ success: false, message: 'Internal server error' });
};
