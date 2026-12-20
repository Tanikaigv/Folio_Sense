require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../models/user-model');

async function seedAdmin() {
  const { MONGO_URI, ADMIN_NAME, ADMIN_EMAIL, ADMIN_MOBILE_NO, ADMIN_ADDRESS, ADMIN_PASSWORD } =
    process.env;
  const requiredText = (value) => typeof value === 'string' && value.trim().length > 0;
  const validEmail = (value) =>
    requiredText(value) &&
    value.trim().length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
  if (
    !requiredText(MONGO_URI) ||
    !requiredText(ADMIN_NAME) ||
    ADMIN_NAME.trim().length > 100 ||
    !validEmail(ADMIN_EMAIL) ||
    !requiredText(ADMIN_MOBILE_NO) ||
    ADMIN_MOBILE_NO.trim().length > 30 ||
    !requiredText(ADMIN_ADDRESS) ||
    ADMIN_ADDRESS.trim().length > 500 ||
    typeof ADMIN_PASSWORD !== 'string' ||
    ADMIN_PASSWORD.length < 8 ||
    Buffer.byteLength(ADMIN_PASSWORD, 'utf8') > 72
  ) {
    throw new Error(
      'Set MONGO_URI, ADMIN_NAME, ADMIN_EMAIL, ADMIN_MOBILE_NO, ADMIN_ADDRESS and ADMIN_PASSWORD. The password must be 8 or more characters and at most 72 UTF-8 bytes.',
    );
  }
  await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  const email = ADMIN_EMAIL.trim().toLowerCase();
  if (await User.exists({ role: 'admin' }))
    throw new Error('An admin account already exists; no account was created or changed.');
  if (await User.exists({ email }))
    throw new Error(
      'An account with this email already exists; no account was created or changed.',
    );
  const password = await bcrypt.hash(ADMIN_PASSWORD, 12);
  await User.create({
    name: ADMIN_NAME.trim(),
    email,
    mobile_no: ADMIN_MOBILE_NO.trim(),
    address: ADMIN_ADDRESS.trim(),
    password,
    role: 'admin',
    status: 'active',
  });
  console.log(
    'Initial admin account created successfully. You can now log in with the admin email and password.',
  );
}

seedAdmin()
  .catch((error) => {
    if (error.code === 11000)
      console.error('Admin seed failed: an account with this email already exists.');
    else console.error('Admin seed failed:', error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
