const mongoose = require('mongoose');
const Organization = require('../models/organization-model');
const OrgRequest = require('../models/org-request-model');
const User = require('../models/user-model');
const { profileChanges } = require('../utils/profile-validation');

exports.list = async (req, res, next) => {
  try {
    return res.json({
      success: true,
      organizations: await Organization.find().select('org_name')
    });
  }
  catch (error) {
    return next(error);
  }
};
exports.create = async (req, res, next) => {
  if (req.user.role !== 'owner') {
    return res.status(403).json({ success: false, message: 'Owner access required' });
  }

  const body = req.body;
  const limits = { org_name: 100, org_details: 1000, address: 500, contact_no: 30 };
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some((key) => !Object.hasOwn(limits, key)) ||
      Object.entries(limits).some(([key, max]) => typeof body[key] !== 'string' || !body[key].trim() || body[key].trim().length > max)) {
    return res.status(400).json({ success: false, message: 'Provide valid organization details' });
  }

  let session;
  try {
    session = await mongoose.startSession();
    let organization;
    await session.withTransaction(async () => {
      [organization] = await Organization.create([{
        org_name: body.org_name.trim(),
        org_details: body.org_details.trim(),
        address: body.address.trim(),
        contact_no: body.contact_no.trim(),
        owner_id: req.user._id,
      }], { session });
      const result = await User.updateOne(
        { _id: req.user._id, role: 'owner', status: 'active' },
        { $addToSet: { org_id: organization._id } },
        { session },
      );
      if (!result.matchedCount) {
        const error = new Error('Active owner account not found');
        error.status = 403;
        throw error;
      }
    });
    return res.status(201).json({ success: true, message: 'Organization created', organization });
  }
  catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, message: error.message });
    return next(error);
  }
  finally {
    if (session) await session.endSession();
  }
};

exports.mine = async (req, res, next) => {
  try {
    return res.json({
      success: true,
      organizations: await Organization.find({ _id: { $in: req.user.org_id || [] } }).select(
        'org_name owner_id',
      ),
    });
  }
  catch (error) {
    return next(error);
  }
};
exports.loadOrganization = async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.orgId))
    return res.status(400).json({ success: false, message: 'Invalid organization ID' });
  try {
    const org = await Organization.findById(req.params.orgId);
    if (!org) return res.status(404).json({ success: false, message: 'Organization not found' });
    req.organization = org;
    return next();
  }
  catch (error) {
    return next(error);
  }
};
exports.requireOwner = (req, res, next) => {
  if (req.user.role !== 'owner' || String(req.organization.owner_id) !== String(req.user._id))
    return res.status(403).json({ success: false, message: 'Organization owner access required' });
  return next();
};
exports.join = async (req, res, next) => {
  try {
    if ((req.user.org_id || []).some((id) => String(id) === String(req.organization._id)))
      return res.status(409).json({ success: false, message: 'Already a member' });
    const request = await OrgRequest.create({
      org_id: req.organization._id,
      owner_id: req.organization.owner_id,
      user_id: req.user._id,
      user_name: req.user.name,
      email: req.user.email,
      mobile_no: req.user.mobile_no,
      address: req.user.address,
    });
    return res.status(201).json({ success: true, request });
  }
  catch (error) {
    return next(error);
  }
};
exports.requests = async (req, res, next) => {
  try {
    return res.json({
      success: true,
      requests: await OrgRequest.find({
        org_id: req.organization._id,
        owner_id: req.user._id,
        status: 'Pending',
      }).sort({ createdAt: 1 }),
    });
  }
  catch (error) {
    return next(error);
  }
};
exports.decide = async (req, res, next) => {
  const { requestId } = req.params;
  if (
    !mongoose.isValidObjectId(requestId) ||
    !['approved', 'rejected'].includes(req.body?.decision)
  )
    return res.status(400).json({ success: false, message: 'Invalid request or decision' });
  let session;
  try {
    session = await mongoose.startSession();
    await session.withTransaction(async () => {
      const request = await OrgRequest.findOneAndUpdate(
        { _id: requestId, org_id: req.organization._id, owner_id: req.user._id, status: 'Pending' },
        { $set: { status: req.body.decision === 'approved' ? 'Accepted' : 'Rejected' } },
        { new: true, session },
      ).select('+password');
      if (!request) {
        const e = new Error('Pending request not found');
        e.status = 404;
        throw e;
      }
      if (req.body.decision === 'approved') {
        if (request.user_id) {
          const updated = await User.updateOne(
            { _id: request.user_id, status: 'active' },
            { $addToSet: { org_id: req.organization._id } },
            { session },
          );
          if (!updated.matchedCount) {
            const e = new Error('Active account not found');
            e.status = 409;
            throw e;
          }
        } else {
          if (!request.password) throw new Error('Pending request has no password');
          if (await User.exists({ email: request.email }).session(session)) {
            const e = new Error('An account with this email already exists');
            e.status = 409;
            throw e;
          }
          await User.create(
            [
              {
                name: request.user_name,
                email: request.email,
                password: request.password,
                mobile_no: request.mobile_no,
                address: request.address,
                role: 'user',
                status: 'active',
                org_id: [req.organization._id],
              },
            ],
            { session },
          );
        }
      }
      await OrgRequest.updateOne({ _id: request._id }, { $unset: { password: 1 } }, { session });
    });
    return res.json({ success: true, message: `Request ${req.body.decision}` });
  }
  catch (error) {
    if (error.status)
      return res.status(error.status).json({ success: false, message: error.message });
    return next(error);
  } finally {
    if (session) await session.endSession();
  }
};
exports.members = async (req, res, next) => {
  try {
    return res.json({
      success: true,
      users: await User.find({ org_id: req.organization._id, role: 'user' }),
    });
  }
  catch (error) {
    return next(error);
  }
};
exports.updateMember = async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.userId))
    return res.status(400).json({ success: false, message: 'Invalid user ID' });
  const changes = profileChanges(req.body);
  if (!changes)
    return res
      .status(400)
      .json({ success: false, message: 'Provide valid name, mobile_no or address' });
  try {
    const user = await User.findOneAndUpdate(
      { _id: req.params.userId, org_id: req.organization._id, role: 'user' },
      { $set: changes },
      { new: true, runValidators: true },
    );
    if (!user) return res.status(404).json({ success: false, message: 'Member not found' });
    return res.json({ success: true, user });
  }
  catch (error) {
    return next(error);
  }
};
exports.removeMember = async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.userId))
    return res.status(400).json({ success: false, message: 'Invalid user ID' });
  try {
    const user = await User.findOneAndUpdate(
      { _id: req.params.userId, org_id: req.organization._id, role: 'user' },
      { $pull: { org_id: req.organization._id } },
      { new: true },
    );
    if (!user) return res.status(404).json({ success: false, message: 'Member not found' });
    return res.json({ success: true, message: 'Membership removed' });
  }
  catch (error) {
    return next(error);
  }
};
