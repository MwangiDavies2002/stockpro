const { query } = require('../config/db');

const FOLLOW_UP_DELAYS = [60, 1440];

function validateFollowUpDelayMinutes(value) {
  const minutes = Number(value);
  if (!FOLLOW_UP_DELAYS.includes(minutes)) {
    throw Object.assign(new Error('Choose a first follow-up of one hour or one day'), { status: 400 });
  }
  return minutes;
}

function formatFollowUpDateTime(delayMinutes, now = new Date()) {
  const minutes = validateFollowUpDelayMinutes(delayMinutes);
  return new Date(now.getTime() + minutes * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
}

async function getAutomaticFollowUp(businessId) {
  const { rows } = await query(
    'SELECT follow_up_delay_minutes FROM crm_assignment_settings WHERE business_id=?',
    [businessId]
  );
  const delayMinutes = rows.length
    ? validateFollowUpDelayMinutes(rows[0].follow_up_delay_minutes)
    : 1440;
  return formatFollowUpDateTime(delayMinutes);
}

module.exports = { FOLLOW_UP_DELAYS, validateFollowUpDelayMinutes, formatFollowUpDateTime, getAutomaticFollowUp };
