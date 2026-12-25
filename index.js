const express = require('express');
require('dotenv').config();
const connectDatabase = require('./databaseConnection');
const authRouter = require('./routes/auth');
const errorHandler = require('./middleware/error-handler');

const app = express();
app.use(express.json({ limit: '16kb' }));
app.use('/api/auth', authRouter);
app.use('/api/organizations', require('./routes/organizations'));
app.use('/api/public-books', require('./routes/public-books'));
app.use('/api/signin-requests', require('./routes/signin-requests'));
app.use('/admin', require('./routes/admin-users'));
app.use((req, res) => res.status(404).json({ success: false, message: 'Route not found' }));
app.use(errorHandler);

async function start() {
  if (!process.env.MONGO_URI || !process.env.JWT_SECRET)
    throw new Error('MONGO_URI and JWT_SECRET are required');
  await connectDatabase();
  const port = process.env.PORT || 8000;
  app.listen(port, () => console.log(`Server is running on port ${port}`));
}
if (require.main === module)
  start().catch((error) => {
    console.error('Startup failed:', error.message);
    process.exitCode = 1;
  });
module.exports = app;
