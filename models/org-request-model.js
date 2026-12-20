const mongoose = require('mongoose');
const schema = new mongoose.Schema(
  {
    org_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true },
    owner_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    user_name: { type: String, required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    password: { type: String, select: false },
    mobile_no: { type: String, required: true },
    address: { type: String, required: true },
    status: { type: String, enum: ['Pending', 'Accepted', 'Rejected'], default: 'Pending' },
  },
  { timestamps: true, collection: 'org_requests' },
);
schema.index(
  { org_id: 1, email: 1 },
  { unique: true, partialFilterExpression: { status: 'Pending' } },
);
schema.set('toJSON', {
  transform: (_doc, value) => {
    delete value.password;
    delete value.__v;
    return value;
  },
});
module.exports = mongoose.model('OrgRequest', schema);
