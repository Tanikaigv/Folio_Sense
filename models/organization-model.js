const mongoose = require('mongoose');
const schema = new mongoose.Schema(
  {
    org_name: { type: String, required: true, trim: true, maxlength: 100 },
    org_details: { type: String, required: true, trim: true, maxlength: 1000 },
    address: { type: String, required: true, trim: true, maxlength: 500 },
    contact_no: { type: String, required: true, trim: true, maxlength: 30 },
    owner_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);
module.exports = mongoose.model('Organization', schema);
