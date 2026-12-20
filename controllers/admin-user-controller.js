const mongoose = require('mongoose');
const User = require('../models/user-model');
const { profileChanges } = require('../utils/profile-validation');

exports.list = async (req, res, next) => {
  try {
    return res.json({ success: true, users: await User.find() });
  }
  catch (error) {
    return next(error);
  }
};
exports.get = async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id))
    return res.status(400).json({ success: false, message: 'Invalid user ID' });
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });
    return res.json({ success: true, user });
  }
  catch (error) {
    return next(error);
  }
};
exports.update = async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id))
    return res.status(400).json({ success: false, message: 'Invalid user ID' });
  const body = req.body;
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    !Object.keys(body).length ||
    Object.keys(body).some(
      (key) => !['name', 'mobile_no', 'address', 'role', 'status'].includes(key),
    )
  ) {
    return res
      .status(400)
      .json({ success: false, message: 'Provide valid profile, role, or status fields' });
  }
  const { role, status, ...profile } = body;
  const changes = Object.keys(profile).length ? profileChanges(profile) : {};
  if (
    !changes ||
    (role !== undefined && !['admin', 'owner', 'user'].includes(role)) ||
    (status !== undefined && !['pending', 'active', 'inactive', 'rejected'].includes(status))
  ) {
    return res.status(400).json({ success: false, message: 'Invalid profile, role, or status' });
  }
  if (role !== undefined) changes.role = role;
  if (status !== undefined) changes.status = status;
  try {
    const user = await User.findByIdAndUpdate(
      req.params.id,
      { $set: changes },
      { new: true, runValidators: true },
    );
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });
    return res.json({ success: true, user });
  }
  catch (error) {
    return next(error);
  }
};
exports.remove = async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id))
    return res.status(400).json({ success: false, message: 'Invalid user ID' });
  try {
    const user = await User.findByIdAndDelete(req.params.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });
    return res.json({ success: true, message: 'User deleted' });
  }
  catch (error) {
    return next(error);
  }
};
