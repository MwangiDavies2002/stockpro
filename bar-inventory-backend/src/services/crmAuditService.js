const { query } = require('../config/db');

async function logChange(businessId, leadId, userId, action, changes) {
  try {
    await query(
      'INSERT INTO crm_audit_log (business_id, lead_id, user_id, action, changes_json) VALUES (?, ?, ?, ?, ?)',
      [businessId, leadId, userId, action, JSON.stringify(changes)]
    );
  } catch (e) {
    console.error('Failed to log CRM change:', e);
  }
}

function diff(oldData, newData, keys) {
  const changes = {};
  for (const key of keys) {
    if (oldData[key] !== newData[key]) {
      changes[key] = { from: oldData[key], to: newData[key] };
    }
  }
  return Object.keys(changes).length ? changes : null;
}

module.exports = { logChange, diff };
