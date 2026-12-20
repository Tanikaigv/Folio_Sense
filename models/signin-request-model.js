const mongoose = require('mongoose');

// Contact details and the password hash are needed to create the account after approval.
const signinRequestSchema = new mongoose.Schema(
  {
    user_name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    organization: { org_name: String, org_details: String, address: String, contact_no: String },
    requested_role: { type: String, required: true, enum: ['admin', 'owner'] },
    status: { type: String, enum: ['Pending', 'Accepted', 'Rejected'], default: 'Pending' },
    password: { type: String, select: false },
    mobile_no: { type: String, required: true, trim: true, maxlength: 30 },
    address: { type: String, required: true, trim: true, maxlength: 500 },
  },
  { timestamps: true, collection: 'signin_requests' },
);
signinRequestSchema.index(
  { email: 1 },
  { unique: true, partialFilterExpression: { status: 'Pending' } },
);
signinRequestSchema.set('toJSON', {
  transform: (_doc, result) => {
    delete result.password;
    delete result.__v;
    return result;
  },
});
module.exports = mongoose.model('SigninRequest', signinRequestSchema);
