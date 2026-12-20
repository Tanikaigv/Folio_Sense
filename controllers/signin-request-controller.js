const mongoose = require('mongoose');
const SigninRequest = require('../models/signin-request-model');
const User = require('../models/user-model');
const Organization = require('../models/organization-model');

exports.listPending = async (req, res, next) => {
  try {
    const requests = await SigninRequest.find({ status: 'Pending' }).sort({ createdAt: 1 });
    return res.json({ success: true, requests });
  }
  catch (error) {
    return next(error);
  }
};

exports.decide = async (req, res, next) => {
  const body = req.body;
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).some((k) => !['user_id', 'decision'].includes(k)) ||
    typeof body.user_id !== 'string' ||
    !mongoose.isValidObjectId(body.user_id) ||
    !['approved', 'rejected'].includes(body.decision)
  ) {
    return res
      .status(400)
      .json({
        success: false,
        message: 'Provide a valid request user_id and decision (approved or rejected)',
      });
  }
  // No user exists before approval: user_id refers to the signin request's _id.
  if (body.decision === 'rejected') {
    try {
      const request = await SigninRequest.findOneAndUpdate(
        { _id: body.user_id, status: 'Pending' },
        { $set: { status: 'Rejected' }, $unset: { password: 1 } },
        { new: true },
      );
      if (!request)
        return res.status(404).json({ success: false, message: 'Pending request not found' });
      return res.json({ success: true, message: 'Request rejected', request });
    }
    catch (error) {
      return next(error);
    }
  }
  let session;
  try {
    session = await mongoose.startSession();
    let user;
    await session.withTransaction(async () => {
      const request = await SigninRequest.findOneAndUpdate(
        { _id: body.user_id, status: 'Pending' },
        { $set: { status: 'Accepted' } },
        { new: true, session },
      ).select('+password');
      if (!request) {
        const error = new Error('Pending request not found');
        error.status = 404;
        throw error;
      }
      if (!request.password) throw new Error('Pending request has no password hash');
      if (await User.exists({ email: request.email }).session(session)) {
        const error = new Error('An account with this email already exists');
        error.status = 409;
        throw error;
      }
      [user] = await User.create(
        [
          {
            name: request.user_name,
            email: request.email,
            password: request.password,
            mobile_no: request.mobile_no,
            address: request.address,
            role: request.requested_role,
            status: 'active',
          },
        ],
        { session },
      );
      if (
        request.requested_role === 'owner' &&
        request.organization &&
        request.organization.org_name
      ) {
        const [organization] = await Organization.create(
          [{ ...request.organization.toObject(), owner_id: user._id }],
          { session },
        );
        await User.updateOne(
          { _id: user._id },
          { $addToSet: { org_id: organization._id } },
          { session },
        );
        user.org_id = [organization._id];
      }
      await SigninRequest.updateOne({ _id: request._id }, { $unset: { password: 1 } }, { session });
    });
    return res.status(200).json({ success: true, message: 'Request approved', user });
  }
  catch (error) {
    if (error.status)
      return res.status(error.status).json({ success: false, message: error.message });
    return next(error);
  } finally {
    if (session) await session.endSession();
  }
};
