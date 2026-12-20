const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
    },
    password: { type: String, required: true, select: false },
    mobile_no: { type: String, required: true, trim: true, maxlength: 30 },
    address: { type: String, required: true, trim: true, maxlength: 500 },
    org_id: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Organization' }],
    role: { type: String, enum: ['admin', 'owner', 'user'], default: 'user' },
    status: {
      type: String,
      enum: ['pending', 'active', 'inactive', 'rejected'],
      default: 'active',
    },
  },
  { timestamps: true },
);

userSchema.set('toJSON', {
  transform: (_doc, user) => {
    delete user.password;
    delete user.__v;
    return user;
  },
});
module.exports = mongoose.model('User', userSchema);
