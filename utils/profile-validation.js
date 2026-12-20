const limits = { name: 100, mobile_no: 30, address: 500 };
exports.profileChanges = (body) => {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.keys(body).length)
    return null;
  const changes = {};
  for (const [key, value] of Object.entries(body)) {
    if (
      !Object.hasOwn(limits, key) ||
      typeof value !== 'string' ||
      !value.trim() ||
      value.trim().length > limits[key]
    )
      return null;
    changes[key] = value.trim();
  }
  return changes;
};
