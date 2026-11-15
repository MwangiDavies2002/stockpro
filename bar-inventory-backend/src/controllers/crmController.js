const { query } = require('../config/db');
const { getBusinessId } = require('../utils/tenant');
const { assignSalesperson } = require('../services/crmAssignment');
const { validateFollowUpDelayMinutes } = require('../services/crmFollowUp');
const v = require('../utils/crmValidation');
const audit = require('../services/crmAuditService');
const scoring = require('../services/crmScoringService');

const LEAD_STAGES = ['new_lead', 'contact_attempted', 'contacted', 'qualified', 'demo_scheduled', 'demo_completed', 'negotiation', 'won', 'lost'];
const LEAD_AUDIT_KEYS = ['name', 'company', 'phone', 'email', 'stage', 'source', 'qualification_score', 'expected_revenue', 'win_chance', 'priority', 'salesperson', 'package_id', 'city', 'industry'];

async function getLeads(req, res, next) {
  try {
    const businessId = getBusinessId(req);
    const [leads, activities] = await Promise.all([
      query(`SELECT l.*,p.name package_name,COALESCE((SELECT SUM(a.id IS NOT NULL) FROM crm_lead_activities a WHERE a.business_id=l.business_id AND a.lead_id=l.id),0) activity_count FROM crm_leads l LEFT JOIN crm_packages p ON p.id=l.package_id AND p.business_id=l.business_id WHERE l.business_id=? ORDER BY l.updated_at DESC,l.id DESC`, [businessId]),
      query(`SELECT a.*,l.name lead_name FROM crm_lead_activities a JOIN crm_leads l ON l.id=a.lead_id AND l.business_id=a.business_id WHERE a.business_id=? ORDER BY a.created_at DESC`, [businessId])
    ]);
    res.json({
      leads: leads.rows.map(l => ({ ...l, interested_plans: v.json(l.interested_plans_json), modules_of_interest: v.json(l.modules_of_interest_json) })),
      activities: activities.rows
    });
  } catch (e) { next(e); }
}

async function getRecentLeads(req, res, next) {
  try {
    const { rows } = await query(`SELECT id,name,company,source,stage,created_at,next_follow_up,next_action,salesperson FROM crm_leads WHERE business_id=? ORDER BY created_at DESC,id DESC LIMIT 8`, [getBusinessId(req)]);
    res.json(rows);
  } catch (e) { next(e); }
}

async function getLead(req, res, next) {
  try {
    const id = Number(req.params.id), businessId = getBusinessId(req);
    const { rows } = await query('SELECT l.*,p.name package_name,c.name customer_name FROM crm_leads l LEFT JOIN crm_packages p ON p.id=l.package_id AND p.business_id=l.business_id LEFT JOIN customers c ON c.id=l.customer_id AND c.business_id=l.business_id WHERE l.id=? AND l.business_id=?', [id, businessId]);
    if (!rows.length) return res.status(404).json({ message: 'Lead not found' });
    const { rows: activities } = await query('SELECT * FROM crm_lead_activities WHERE lead_id=? AND business_id=? ORDER BY created_at DESC', [id, businessId]);
    res.json({ ...rows[0], interested_plans: v.json(rows[0].interested_plans_json), modules_of_interest: v.json(rows[0].modules_of_interest_json), activities });
  } catch (e) { next(e); }
}

async function getLeadAuditLog(req, res, next) {
  try {
    const id = Number(req.params.id), businessId = getBusinessId(req);
    const { rows } = await query('SELECT a.*, u.name user_name FROM crm_audit_log a LEFT JOIN users u ON u.id=a.user_id WHERE a.lead_id=? AND a.business_id=? ORDER BY a.created_at DESC', [id, businessId]);
    res.json(rows.map(r => ({ ...r, changes: v.json(r.changes_json) })));
  } catch (e) { next(e); }
}

async function saveLead(req, res, next) {
  try {
    const businessId = getBusinessId(req), b = req.body;
    const name = v.text(b.name, 'Lead name', 150, true);
    const company = v.text(b.company, 'Company', 150);
    const phone = v.text(b.phone, 'Phone', 30);
    const email = v.text(b.email, 'Email', 150);
    const source = v.text(b.source, 'Source', 120);
    const reference = v.text(b.reference, 'Reference', 40);
    const stage = b.stage || 'new_lead';
    const priority = b.priority || 'normal';
    const score = v.validateNumber(b.qualificationScore ?? 0, 'Qualification score', { min: 0, max: 100, integer: true });
    const chance = v.validateNumber(b.winChance ?? 10, 'Win chance', { min: 0, max: 100, integer: true });
    const revenue = v.validateNumber(b.expectedRevenue ?? 0, 'Expected revenue', { min: 0 });
    const paid = v.validateNumber(b.paidAmount ?? 0, 'Paid amount', { min: 0 });
    const packageId = b.packageId ? Number(b.packageId) : null;

    v.validateEmail(email);
    if (!LEAD_STAGES.includes(stage)) v.fail('Choose a valid pipeline stage');
    if (!['low', 'normal', 'high', 'urgent'].includes(priority)) v.fail('Choose a valid priority');

    let packageRow = null;
    if (packageId) {
      packageRow = (await query('SELECT id,price FROM crm_packages WHERE id=? AND business_id=?', [packageId, businessId])).rows[0];
      if (!packageRow) v.fail('Choose a package belonging to this business');
    }

    const customerId = Number(b.customerId) || null;
    if (customerId && !(await query('SELECT id FROM customers WHERE id=? AND business_id=?', [customerId, businessId])).rows.length) {
      v.fail('Choose a customer belonging to this business');
    }

    const plans = v.validateList(b.interestedPlans, 'Plan', 30, 120);
    const modules = v.validateList(b.modulesOfInterest, 'Module of interest', 80, 100);
    const monthlyBudget = v.validateNumber(b.monthlyBudget, 'Monthly budget', { min: 0 });
    const usersCount = v.validateNumber(b.usersCount, 'Users count', { min: 0, integer: true });
    const branchesCount = v.validateNumber(b.branchesCount, 'Branches count', { min: 0, integer: true });
    const quotationAmount = v.validateNumber(b.quotationAmount, 'Quotation amount', { min: 0 });
    const paymentRequired = v.validateNumber(b.paymentRequiredToConvert, 'Payment required to convert', { min: 0 });

    const decisionMaker = b.decisionMaker || null;
    if (decisionMaker && !['yes', 'no', 'unknown'].includes(decisionMaker)) v.fail('Choose a valid decision-maker response');

    const id = req.params.id ? Number(req.params.id) : null;
    let oldLead = null;
    if (id) {
      const { rows } = await query('SELECT * FROM crm_leads WHERE id=? AND business_id=?', [id, businessId]);
      if (!rows.length) return res.status(404).json({ message: 'Lead not found' });
      oldLead = rows[0];
    }

    let salesperson = v.text(b.salesperson, 'Salesperson', 120);
    if (!id && !salesperson) salesperson = await assignSalesperson(businessId, { city: b.city, source });

    const fields = [
      name, company, phone, email, reference, stage, source, score, revenue, chance,
      v.text(b.quotation, 'Quotation', 150), paid, priority, salesperson,
      v.dbDate(v.text(b.nextFollowUp, 'Next follow-up', 20)),
      v.text(b.nextAction, 'Next action', 180),
      v.text(b.lostReason, 'Lost reason', 300),
      customerId, packageId, packageId ? (Number(b.packagePrice ?? packageRow.price)) : null,
      v.text(b.city, 'City / town', 100),
      v.text(b.industry, 'Industry', 100),
      v.text(b.sourceDetail, 'Source detail', 180),
      JSON.stringify(plans), JSON.stringify(modules),
      v.text(b.needs, 'What they need', 8000),
      monthlyBudget, decisionMaker,
      v.text(b.buyTiming, 'Buying timeframe', 40),
      usersCount, branchesCount,
      v.dateOnly(b.expectedCloseDate, 'Expected close date'),
      quotationAmount,
      v.dateOnly(b.quotationSentDate, 'Quotation sent date'),
      paymentRequired
    ];

    if (fields[14] && !/^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2})?$/.test(fields[14])) v.fail('Enter a valid follow-up date and time');
    if (fields[19] !== null && (!Number.isFinite(fields[19]) || fields[19] < 0)) v.fail('Enter a valid package price');

    const extendedColumns = ',city=?,industry=?,source_detail=?,interested_plans_json=?,modules_of_interest_json=?,needs=?,monthly_budget=?,decision_maker=?,buy_timing=?,users_count=?,branches_count=?,expected_close_date=?,quotation_amount=?,quotation_sent_date=?,payment_required_to_convert=?';
    if (id) {
      await query(`UPDATE crm_leads SET name=?,company=?,phone=?,email=?,reference=?,stage=?,source=?,qualification_score=?,expected_revenue=?,win_chance=?,quotation=?,paid_amount=?,priority=?,salesperson=?,next_follow_up=?,next_action=?,lost_reason=?,customer_id=?,package_id=?,package_price=?${extendedColumns},updated_at=CURRENT_TIMESTAMP WHERE id=? AND business_id=?`, [...fields, id, businessId]);
      const { rows: updatedRows } = await query('SELECT * FROM crm_leads WHERE id=? AND business_id=?', [id, businessId]);
      const changes = audit.diff(oldLead, updatedRows[0], LEAD_AUDIT_KEYS);
      if (changes) await audit.logChange(businessId, id, req.user?.id, 'update', changes);
    } else {
      fields.splice(0, 0, businessId);
      fields.push(req.user?.id || null);
      const result = await query('INSERT INTO crm_leads (business_id,name,company,phone,email,reference,stage,source,qualification_score,expected_revenue,win_chance,quotation,paid_amount,priority,salesperson,next_follow_up,next_action,lost_reason,customer_id,package_id,package_price,city,industry,source_detail,interested_plans_json,modules_of_interest_json,needs,monthly_budget,decision_maker,buy_timing,users_count,branches_count,expected_close_date,quotation_amount,quotation_sent_date,payment_required_to_convert,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', fields);
      req.params.id = result.insertId;
      if (!reference) await query('UPDATE crm_leads SET reference=? WHERE id=? AND business_id=?', [`LD-${String(result.insertId).padStart(6, '0')}`, result.insertId, businessId]);
      await audit.logChange(businessId, result.insertId, req.user?.id, 'create', { name });
    }
    await scoring.updateLeadScore(businessId, req.params.id);
    const { rows } = await query(`SELECT l.*,p.name package_name,c.name customer_name FROM crm_leads l LEFT JOIN crm_packages p ON p.id=l.package_id AND p.business_id=l.business_id LEFT JOIN customers c ON c.id=l.customer_id AND c.business_id=l.business_id WHERE l.id=? AND l.business_id=?`, [req.params.id, businessId]);
    res.status(id ? 200 : 201).json({ ...rows[0], interested_plans: v.json(rows[0].interested_plans_json), modules_of_interest: v.json(rows[0].modules_of_interest_json) });
  } catch (e) { next(e); }
}

async function logLeadActivity(req, res, next) {
  try {
    const businessId = getBusinessId(req), id = Number(req.params.id);
    const { rows: existing } = await query('SELECT * FROM crm_leads WHERE id=? AND business_id=?', [id, businessId]);
    if (!existing.length) return res.status(404).json({ message: 'Lead not found' });

    const b = req.body;
    const kind = v.text(b.kind, 'Contact type', 30, true);
    if (!['phone_call', 'email', 'meeting', 'message', 'note', 'other'].includes(kind)) v.fail('Choose a valid contact type');

    const direction = b.direction || 'outbound';
    if (!['outbound', 'inbound'].includes(direction)) v.fail('Choose a valid direction');

    const minutes = v.validateNumber(b.minutes, 'Minutes', { min: 0, max: 1440, integer: true });
    const stage = b.stageAfter || existing[0].stage;
    if (!LEAD_STAGES.includes(stage)) v.fail('Choose a valid pipeline stage');

    const follow = v.text(b.nextFollowUp, 'Next follow-up', 20);
    const when = v.dbDate(v.text(b.when, 'Contact time', 20));

    if (follow && !/^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2})?$/.test(follow)) v.fail('Enter a valid follow-up date and time');
    if (when && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(when)) v.fail('Enter a valid contact date and time');

    await query('INSERT INTO crm_lead_activities (business_id,lead_id,kind,direction,outcome,spoke_with,minutes,discussion,next_follow_up,next_action,stage_after,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)', [businessId, id, kind, direction, v.text(b.outcome, 'Outcome', 100), v.text(b.spokeWith, 'Spoke with', 120), minutes, v.text(b.discussion, 'Discussion', 8000), v.dbDate(follow), v.text(b.nextAction, 'Next action', 180), stage, req.user?.id || null, when]);
    await query('UPDATE crm_leads SET stage=?,next_follow_up=?,next_action=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND business_id=?', [stage, v.dbDate(follow), v.text(b.nextAction, 'Next action', 180), id, businessId]);
    if (stage !== existing[0].stage) {
      await audit.logChange(businessId, id, req.user?.id, 'stage_change', { stage: { from: existing[0].stage, to: stage } });
    }
    const { rows } = await query('SELECT * FROM crm_lead_activities WHERE lead_id=? AND business_id=? ORDER BY id DESC LIMIT 1', [id, businessId]);
    res.status(201).json(rows[0]);
  } catch (e) { next(e); }
}
async function getMessageTemplates(req,res,next){try{const businessId=getBusinessId(req);const{rows}=await query('SELECT id,channel,name,subject,body,active,created_at,updated_at FROM crm_message_templates WHERE business_id=? ORDER BY active DESC,channel,name',[businessId]);res.json(rows);}catch(e){next(e);}}
async function saveMessageTemplate(req, res, next) {
  try {
    if (!req.user?.is_owner && req.user?.role !== 'admin') v.fail('Only an owner or administrator can manage message templates', 403);
    const businessId = getBusinessId(req), b = req.body;
    const channel = v.text(b.channel, 'Channel', 20, true);
    const name = v.text(b.name, 'Template name', 120, true);
    const subject = v.text(b.subject, 'Subject', 255);
    const body = v.text(b.body, 'Message', 4000, true);
    if (!['whatsapp', 'email'].includes(channel)) v.fail('Choose WhatsApp or email');
    if (channel === 'email' && !subject) v.fail('Email templates need a subject');
    const id = req.params.id ? Number(req.params.id) : null;
    if (id) {
      const { rowCount } = await query('UPDATE crm_message_templates SET channel=?,name=?,subject=?,body=?,active=? WHERE id=? AND business_id=?', [channel, name, subject, body, b.active === false ? 0 : 1, id, businessId]);
      if (!rowCount) return res.status(404).json({ message: 'Template not found' });
    } else {
      await query('INSERT INTO crm_message_templates (business_id,channel,name,subject,body,active,created_by) VALUES (?,?,?,?,?,?,?)', [businessId, channel, name, subject, body, b.active === false ? 0 : 1, req.user?.id || null]);
    }
    const { rows } = await query('SELECT id,channel,name,subject,body,active,created_at,updated_at FROM crm_message_templates WHERE business_id=? ORDER BY active DESC,channel,name', [businessId]);
    res.status(id ? 200 : 201).json(rows);
  } catch (e) { next(e); }
}

async function registerLead(req, res, next) {
  try {
    const businessId = getBusinessId(req), id = Number(req.params.id);
    const { rows } = await query('SELECT * FROM crm_leads WHERE id=? AND business_id=?', [id, businessId]);
    if (!rows.length) return res.status(404).json({ message: 'Lead not found' });
    let customerId = Number(req.body.customerId) || null;
    if (customerId) {
      if (!(await query('SELECT id FROM customers WHERE id=? AND business_id=?', [customerId, businessId])).rows.length) v.fail('Choose an existing customer in this business');
    } else {
      const lead = rows[0], result = await query('INSERT INTO customers (business_id,name,phone,email,contact_type,entity_type,currency_code,credit_limit,balance,active) VALUES (?,?,?,?,?,?,?,?,?,1)', [businessId, lead.company || lead.name, lead.phone, lead.email, 'customer', 'business', 'KES', 0, 0]);
      customerId = result.insertId;
    }
    await query("UPDATE crm_leads SET customer_id=?,stage='won',updated_at=CURRENT_TIMESTAMP WHERE id=? AND business_id=?", [customerId, id, businessId]);
    const { rows: customer } = await query('SELECT * FROM customers WHERE id=? AND business_id=?', [customerId, businessId]);
    res.status(201).json({ customer: customer[0], message: 'Lead linked to customer register' });
  } catch (e) { next(e); }
}

async function overview(req, res, next) {
  try {
    const businessId = getBusinessId(req);
    const [customers, activities, packages, assignments, leadStats] = await Promise.all([
      query(`SELECT c.id,c.name,c.phone,c.email,c.customer_group,c.assigned_to,c.balance,c.active,COALESCE(cp.stage,'customer') stage,cp.source,COALESCE(cp.estimated_value,0) estimated_value,
        (SELECT MAX(a.created_at) FROM crm_activities a WHERE a.business_id=c.business_id AND a.customer_id=c.id) last_activity,
        (SELECT MIN(a.next_follow_up) FROM crm_activities a WHERE a.business_id=c.business_id AND a.customer_id=c.id AND a.next_follow_up>=CURDATE()) next_follow_up
        FROM customers c LEFT JOIN crm_profiles cp ON cp.customer_id=c.id AND cp.business_id=c.business_id WHERE c.business_id=? ORDER BY c.name`, [businessId]),
      query(`SELECT a.*,c.name customer_name FROM crm_activities a JOIN customers c ON c.id=a.customer_id AND c.business_id=a.business_id WHERE a.business_id=? ORDER BY a.created_at DESC LIMIT 100`, [businessId]),
      query('SELECT * FROM crm_packages WHERE business_id=? ORDER BY active DESC,name', [businessId]),
      query(`SELECT cp.*,c.name customer_name,p.name package_name FROM crm_customer_packages cp JOIN customers c ON c.id=cp.customer_id AND c.business_id=cp.business_id JOIN crm_packages p ON p.id=cp.package_id AND p.business_id=cp.business_id WHERE cp.business_id=? ORDER BY cp.created_at DESC`, [businessId]),
      query(`SELECT salesperson, COUNT(*) total, SUM(CASE WHEN stage='won' THEN 1 ELSE 0 END) won, AVG(CASE WHEN stage='won' THEN julianday(updated_at) - julianday(created_at) ELSE NULL END) * 1440 avg_won_minutes FROM crm_leads WHERE business_id=? GROUP BY salesperson`, [businessId]),
    ]);
    res.json({
      customers: customers.rows,
      activities: activities.rows,
      packages: packages.rows.map(p => ({ ...p, features: v.json(p.features_json) })),
      assignments: assignments.rows,
      leadStats: leadStats.rows
    });
  } catch (e) { next(e); }
}

async function addActivity(req, res, next) {
  try {
    const businessId = getBusinessId(req), customerId = Number(req.body.customerId);
    if (!Number.isInteger(customerId) || !(await query('SELECT id FROM customers WHERE id=? AND business_id=?', [customerId, businessId])).rows.length) v.fail('Choose a valid customer');
    const kind = v.text(req.body.kind, 'Activity type', 30, true), title = v.text(req.body.title, 'Title', 180, true), notes = v.text(req.body.notes, 'Notes', 5000), follow = v.text(req.body.nextFollowUp, 'Follow-up date', 10);
    if (!['call', 'email', 'meeting', 'note', 'task'].includes(kind)) v.fail('Choose a valid activity type');
    if (follow && !/^\d{4}-\d{2}-\d{2}$/.test(follow)) v.fail('Enter a valid follow-up date');
    const result = await query('INSERT INTO crm_activities (business_id,customer_id,kind,title,notes,next_follow_up,created_by) VALUES (?,?,?,?,?,?,?)', [businessId, customerId, kind, title, notes, follow, req.user?.id || null]);
    const { rows } = await query('SELECT a.*,c.name customer_name FROM crm_activities a JOIN customers c ON c.id=a.customer_id WHERE a.id=? AND a.business_id=?', [result.insertId, businessId]);
    res.status(201).json(rows[0]);
  } catch (e) { next(e); }
}

async function updateProfile(req, res, next) {
  try {
    const businessId = getBusinessId(req), customerId = Number(req.params.id), stage = v.text(req.body.stage, 'Stage', 24, true), source = v.text(req.body.source, 'Source', 120), estimatedValue = Number(req.body.estimatedValue || 0);
    if (!['lead', 'qualified', 'proposal', 'customer', 'inactive', 'lost'].includes(stage)) v.fail('Choose a valid pipeline stage');
    if (!Number.isFinite(estimatedValue) || estimatedValue < 0 || estimatedValue > 999999999) v.fail('Enter a valid estimated value');
    if (!(await query('SELECT id FROM customers WHERE id=? AND business_id=?', [customerId, businessId])).rows.length) return res.status(404).json({ message: 'Customer not found' });
    await query(`INSERT INTO crm_profiles (business_id,customer_id,stage,source,estimated_value) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE stage=VALUES(stage),source=VALUES(source),estimated_value=VALUES(estimated_value)`, [businessId, customerId, stage, source, estimatedValue]);
    const { rows } = await query('SELECT customer_id,stage,source,estimated_value FROM crm_profiles WHERE customer_id=? AND business_id=?', [customerId, businessId]); res.json(rows[0]);
  } catch (e) { next(e); }
}

async function savePackage(req, res, next) {
  try {
    const businessId = getBusinessId(req), name = v.text(req.body.name, 'Package name', 120, true), description = v.text(req.body.description, 'Description', 2000), currency = (v.text(req.body.currency, 'Currency', 3) || 'KES').toUpperCase(), price = Number(req.body.price);
    if (!/^[A-Z]{3}$/.test(currency)) v.fail('Enter a valid three-letter currency');
    if (!Number.isFinite(price) || price < 0 || price > 999999999) v.fail('Enter a valid package price');
    const features = Array.isArray(req.body.features) ? req.body.features.map(x => v.text(x, 'Feature', 160, true)).filter(Boolean) : [];
    if (features.length > 30) v.fail('A package can have up to 30 features');
    const id = req.params.id ? Number(req.params.id) : null, active = req.body.active === false ? 0 : 1;
    if (id) {
      const result = await query('UPDATE crm_packages SET name=?,description=?,price=?,currency=?,features_json=?,active=? WHERE id=? AND business_id=?', [name, description, price, currency, JSON.stringify(features), active, id, businessId]);
      if (!result.rowCount) return res.status(404).json({ message: 'Package not found' });
    }
    else {
      const result = await query('INSERT INTO crm_packages (business_id,name,description,price,currency,features_json,active) VALUES (?,?,?,?,?,?,?)', [businessId, name, description, price, currency, JSON.stringify(features), active]);
      req.params.id = result.insertId;
    }
    const { rows } = await query('SELECT * FROM crm_packages WHERE id=? AND business_id=?', [req.params.id, businessId]);
    res.status(id ? 200 : 201).json({ ...rows[0], features: v.json(rows[0].features_json) });
  } catch (e) { if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'A package with that name already exists' }); next(e); }
}

async function assignPackage(req, res, next) {
  try {
    const businessId = getBusinessId(req), customerId = Number(req.body.customerId), packageId = Number(req.body.packageId), status = req.body.status || 'proposed';
    if (!['proposed', 'active', 'paused', 'ended'].includes(status)) v.fail('Choose a valid package status');
    const { rows } = await query('SELECT id,price FROM crm_packages WHERE id=? AND business_id=? AND active=1', [packageId, businessId]);
    if (!rows.length) v.fail('Choose an active package');
    if (!(await query('SELECT id FROM customers WHERE id=? AND business_id=?', [customerId, businessId])).rows.length) v.fail('Choose a valid customer');
    const price = req.body.price === undefined ? Number(rows[0].price) : Number(req.body.price); if (!Number.isFinite(price) || price < 0) v.fail('Enter a valid price');
    const start = v.text(req.body.startDate, 'Start date', 10), end = v.text(req.body.endDate, 'End date', 10), notes = v.text(req.body.notes, 'Notes', 2000);
    const result = await query('INSERT INTO crm_customer_packages (business_id,customer_id,package_id,price,status,start_date,end_date,notes) VALUES (?,?,?,?,?,?,?,?)', [businessId, customerId, packageId, price, status, start || null, end || null, notes]);
    const saved = await query('SELECT cp.*,c.name customer_name,p.name package_name FROM crm_customer_packages cp JOIN customers c ON c.id=cp.customer_id AND c.business_id=cp.business_id JOIN crm_packages p ON p.id=cp.package_id AND p.business_id=cp.business_id WHERE cp.id=? AND cp.business_id=?', [result.insertId, businessId]); res.status(201).json(saved.rows[0]);
  } catch (e) { next(e); }
}

async function getAssignmentSettings(req, res, next) {
  try {
    const businessId = getBusinessId(req);
    const [settings, people] = await Promise.all([
      query('SELECT enabled,fallback_salespeople_json,rules_json,follow_up_delay_minutes FROM crm_assignment_settings WHERE business_id=?', [businessId]),
      query('SELECT id,name,role FROM users WHERE business_id=? AND active=1 ORDER BY name', [businessId]),
    ]);
    const row = settings.rows[0];
    res.json({ enabled: !!row?.enabled, fallbackSalespeople: row ? v.json(row.fallback_salespeople_json) : [], rules: row ? v.json(row.rules_json) : [], followUpDelayMinutes: row ? Number(row.follow_up_delay_minutes) : 1440, salespeople: people.rows });
  } catch (e) { next(e); }
}

async function saveAssignmentSettings(req, res, next) {
  try {
    if (!req.user?.is_owner && req.user?.role !== 'admin') return res.status(403).json({ message: 'Only an owner or administrator can change assignment rules' });
    const businessId = getBusinessId(req), body = req.body || {};
    if (typeof body.enabled !== 'boolean') v.fail('Choose whether automatic assignment is enabled');
    let followUpDelayMinutes;
    try { followUpDelayMinutes = validateFollowUpDelayMinutes(body.followUpDelayMinutes ?? 1440); }
    catch (error) { v.fail(error.message); }
    const { rows: people } = await query('SELECT name FROM users WHERE business_id=? AND active=1 ORDER BY name', [businessId]);
    const canonical = new Map(people.map(row => [String(row.name).trim().toLocaleLowerCase(), row.name]));
    const team = (value, label) => {
      if (!Array.isArray(value) || value.length > 50) v.fail(`Choose up to 50 ${label.toLowerCase()}`);
      const names = value.map(name => {
        const cleanName = v.text(name, 'Salesperson', 120, true), valid = canonical.get(String(cleanName || '').toLocaleLowerCase());
        if (!valid) v.fail('Choose active salespeople from this business');
        return valid;
      });
      return [...new Map(names.map(name => [name.toLocaleLowerCase(), name])).values()];
    };
    const fallback = team(body.fallbackSalespeople, 'fallback salespeople');
    if (!Array.isArray(body.rules) || body.rules.length > 30) v.fail('Add up to 30 assignment rules');
    const rules = body.rules.map(rule => {
      if (!rule || typeof rule !== 'object' || Array.isArray(rule)) v.fail('Invalid assignment rule');
      const city = v.text(rule.city, 'City or town', 100), source = v.text(rule.source, 'Lead source', 120), salespeople = team(rule.salespeople, 'rule salespeople');
      if (!city && !source) v.fail('Each rule must match a city or lead source');
      if (!salespeople.length) v.fail('Choose at least one salesperson for every rule');
      return { city, source, salespeople };
    });
    if (body.enabled && !fallback.length && !rules.length) v.fail('Add a fallback salesperson or at least one rule before enabling automatic assignment');
    await query('INSERT INTO crm_assignment_settings (business_id,enabled,fallback_salespeople_json,rules_json,follow_up_delay_minutes) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE enabled=VALUES(enabled),fallback_salespeople_json=VALUES(fallback_salespeople_json),rules_json=VALUES(rules_json),follow_up_delay_minutes=VALUES(follow_up_delay_minutes)', [businessId, body.enabled ? 1 : 0, JSON.stringify(fallback), JSON.stringify(rules), followUpDelayMinutes]);
    res.json({ enabled: body.enabled, fallbackSalespeople: fallback, rules, followUpDelayMinutes });
  } catch (e) { next(e); }
}

module.exports={overview,getLeads,getRecentLeads,getLead,getLeadAuditLog,saveLead,logLeadActivity,getMessageTemplates,saveMessageTemplate,registerLead,updateProfile,addActivity,savePackage,assignPackage,getAssignmentSettings,saveAssignmentSettings};
