const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const Organization = require('../models/organization-model');
const OrgRequest = require('../models/org-request-model');
const jwt = require('jsonwebtoken');
const User = require('../models/user-model');
const SigninRequest = require('../models/signin-request-model');
const { profileChanges } = require('../utils/profile-validation');

const validEmail = (value) =>
  typeof value === 'string' &&
  value.trim().length <= 254 &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
const validText = (value, max) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max;
// bcrypt considers at most 72 UTF-8 bytes; reject longer passwords rather than silently truncating.
const validPassword = (value) =>
  typeof value === 'string' && value.length >= 8 && Buffer.byteLength(value, 'utf8') <= 72;
const validBody = (body) => body && typeof body === 'object' && !Array.isArray(body);
const onlyFields = (body, fields) => Object.keys(body).every((key) => fields.includes(key));
const createToken = (user) =>
  jwt.sign({}, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    subject: String(user._id),
    expiresIn: '3h',
  });

exports.signup = async (req, res, next) => {
  try {
    const body = req.body;
    if (
      !validBody(body) ||
      !onlyFields(body, [
        'name',
        'email',
        'password',
        'mobile_no',
        'address',
        'preferred_role',
        'organization',
        'org_id',
      ]) ||
      !validText(body.name, 100) ||
      !validEmail(body.email) ||
      !validPassword(body.password) ||
      !validText(body.mobile_no, 30) ||
      !validText(body.address, 500) ||
      (body.preferred_role !== undefined && !['admin', 'owner'].includes(body.preferred_role))
    ) {
      return res
        .status(400)
        .json({
          success: false,
          message:
            'Provide valid name, email, password (at least 8 characters and at most 72 UTF-8 bytes), mobile_no and address',
        });
    }
    if (body.preferred_role === 'owner') {
      const org = body.organization;
      if (
        !validBody(org) ||
        !onlyFields(org, ['org_name', 'org_details', 'address', 'contact_no']) ||
        !validText(org.org_name, 100) ||
        !validText(org.org_details, 1000) ||
        !validText(org.address, 500) ||
        !validText(org.contact_no, 30) ||
        body.org_id !== undefined
      ) {
        return res
          .status(400)
          .json({
            success: false,
            message: 'Valid organization details are required for an owner',
          });
      }
    } else if (
      body.organization !== undefined ||
      (body.preferred_role && body.org_id !== undefined)
    ) {
      return res.status(400).json({ success: false, message: 'Invalid organization selection' });
    }
    if (
      body.org_id !== undefined &&
      (typeof body.org_id !== 'string' || !mongoose.isValidObjectId(body.org_id))
    ) {
      return res.status(400).json({ success: false, message: 'Invalid organization' });
    }
    const email = body.email.trim().toLowerCase();
    if (await User.exists({ email }))
      return res
        .status(409)
        .json({ success: false, message: 'An account with this email already exists' });
    if (await SigninRequest.exists({ email, status: 'Pending' }))
      return res
        .status(409)
        .json({ success: false, message: 'A pending request already exists for this email' });
    if (await OrgRequest.exists({ email, status: 'Pending' }))
      return res
        .status(409)
        .json({ success: false, message: 'A pending organization request already exists' });
    const org = body.org_id ? await Organization.findById(body.org_id) : null;
    if (body.org_id && !org)
      return res.status(400).json({ success: false, message: 'Organization not found' });
    const password = await bcrypt.hash(body.password, 12);
    if (org) {
      const request = await OrgRequest.create({
        org_id: org._id,
        owner_id: org.owner_id,
        user_name: body.name.trim(),
        email,
        password,
        mobile_no: body.mobile_no.trim(),
        address: body.address.trim(),
      });
      return res
        .status(201)
        .json({
          success: true,
          message: 'Organization request submitted for owner approval',
          request,
        });
    }
    if (body.preferred_role !== undefined) {
      const request = await SigninRequest.create({
        user_name: body.name.trim(),
        email,
        password,
        mobile_no: body.mobile_no.trim(),
        address: body.address.trim(),
        requested_role: body.preferred_role,
        ...(body.organization ? { organization: body.organization } : {}),
      });
      return res
        .status(201)
        .json({ success: true, message: 'Signup request submitted for admin approval', request });
    }
    const user = await User.create({
      name: body.name.trim(),
      email,
      password,
      mobile_no: body.mobile_no.trim(),
      address: body.address.trim(),
    });
    return res
      .status(201)
      .json({ success: true, message: 'Signup successful', token: createToken(user), user });
  }
  catch (error) {
    return next(error);
  }
};

exports.login = async (req, res, next) => {
  try {
    const body = req.body;
    if (
      !validBody(body) ||
      !onlyFields(body, ['email', 'password']) ||
      !validEmail(body.email) ||
      typeof body.password !== 'string' ||
      !body.password ||
      Buffer.byteLength(body.password, 'utf8') > 72
    ) {
      return res
        .status(400)
        .json({ success: false, message: 'Provide a valid email and password' });
    }
    const user = await User.findOne({ email: body.email.trim().toLowerCase() }).select('+password');
    if (
      !user ||
      !user.password ||
      !(await bcrypt.compare(body.password, user.password)) ||
      user.status !== 'active'
    ) {
      return res
        .status(401)
        .json({ success: false, message: 'Invalid credentials or account unavailable' });
    }
    return res.json({ success: true, message: 'Login successful', token: createToken(user), user });
  }
  catch (error) {
    return next(error);
  }
};

exports.me = (req, res) => res.json({ success: true, user: req.user });

exports.updateMe = async (req, res, next) => {
  const changes = profileChanges(req.body);
  if (!changes)
    return res
      .status(400)
      .json({ success: false, message: 'Provide valid name, mobile_no or address fields' });
  try {
    const user = await User.findByIdAndUpdate(
      req.user._id,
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

// Tokens are stateless: the client must remove its copy to complete logout.
exports.logout = (req, res) =>
  res.json({ success: true, message: 'Discard your token to complete logout' });
