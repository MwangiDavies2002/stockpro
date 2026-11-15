const { query } = require('../config/db');

const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};

const text = (value, label, max, required = false) => {
  if (value !== undefined && value !== null && typeof value === 'object') {
    fail(`Invalid ${label}`);
  }
  const result = String(value ?? '').trim();
  if (result.length > max || (required && !result)) {
    fail(`${label} is required and must be ${max} characters or fewer`);
  }
  return result || null;
};

const json = (value) => {
  try {
    return typeof value === 'string' ? JSON.parse(value) : value;
  } catch {
    return [];
  }
};

const dbDate = (value) => (value ? String(value).replace('T', ' ') : null);

const dateOnly = (value, label) => {
  const result = text(value, label, 10);
  if (result && !/^\d{4}-\d{2}-\d{2}$/.test(result)) {
    fail(`Enter a valid ${label.toLowerCase()}`);
  }
  return result;
};

const validateEmail = (email) => {
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fail('Enter a valid email');
  }
};

const validateList = (value, label, maxItems, maxLength) => {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > maxItems) {
    fail(`Choose up to ${maxItems} ${label.toLowerCase()}`);
  }
  return value.map((item) => text(item, label, maxLength, true));
};

const validateNumber = (value, label, { min, max, integer = false, finite = true } = {}) => {
  if (value === '' || value == null) return null;
  const n = Number(value);
  if (finite && !Number.isFinite(n)) fail(`Enter a valid ${label.toLowerCase()}`);
  if (integer && !Number.isInteger(n)) fail(`${label} must be an integer`);
  if (min !== undefined && n < min) fail(`${label} must be at least ${min}`);
  if (max !== undefined && n > max) fail(`${label} must be at most ${max}`);
  return n;
};

module.exports = {
  fail,
  text,
  json,
  dbDate,
  dateOnly,
  validateEmail,
  validateList,
  validateNumber,
};
