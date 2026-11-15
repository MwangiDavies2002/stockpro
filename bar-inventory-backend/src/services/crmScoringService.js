const { query } = require('../config/db');

async function calculateScore(lead) {
  let score = 0;
  
  // Basic contact info (max 30)
  if (lead.email) score += 10;
  if (lead.phone) score += 10;
  if (lead.company) score += 10;
  
  // Intent & Qualification (max 40)
  if (lead.needs && lead.needs.length > 20) score += 10;
  if (lead.monthly_budget > 0) score += 10;
  if (lead.decision_maker === 'yes') score += 10;
  if (lead.buy_timing && lead.buy_timing !== 'unknown') score += 10;
  
  // Potential value (max 30)
  if (lead.expected_revenue > 100000) score += 30;
  else if (lead.expected_revenue > 50000) score += 20;
  else if (lead.expected_revenue > 0) score += 10;
  
  return score;
}

async function updateLeadScore(businessId, leadId) {
  const { rows } = await query('SELECT * FROM crm_leads WHERE id=? AND business_id=?', [leadId, businessId]);
  if (!rows.length) return;
  const lead = rows[0];
  const newScore = await calculateScore(lead);
  
  if (newScore !== lead.qualification_score) {
    await query('UPDATE crm_leads SET qualification_score=? WHERE id=? AND business_id=?', [newScore, leadId, businessId]);
    return newScore;
  }
}

module.exports = { calculateScore, updateLeadScore };
