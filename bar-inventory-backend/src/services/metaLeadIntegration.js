const crypto = require('node:crypto');
const { query, getClient } = require('../config/db');
const { decrypt } = require('../utils/secrets');
const { assignSalesperson } = require('./crmAssignment');
const { getAutomaticFollowUp } = require('./crmFollowUp');

const MAX_ATTEMPTS = 5;
const STAGE = 'new_lead';

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function verifyMetaSignature(rawBody, signature, appSecret) {
  if (!Buffer.isBuffer(rawBody) || typeof signature !== 'string' || !appSecret) return false;
  const expected = `sha256=${crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
  return safeEqual(signature, expected);
}

function mapMetaLeadFields(fieldData) {
  const fields = {};
  for (const field of Array.isArray(fieldData) ? fieldData : []) {
    if (!field || typeof field.name !== 'string') continue;
    const key = field.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    const value = Array.isArray(field.values) ? field.values[0] : '';
    if (typeof value === 'string') fields[key] = value.trim();
  }
  const firstName = fields.firstname || fields.first || '';
  const lastName = fields.lastname || fields.last || '';
  return {
    name: fields.fullname || fields.name || `${firstName} ${lastName}`.trim(),
    company: fields.companyname || fields.company || '',
    phone: fields.phonenumber || fields.phone || fields.mobilephone || fields.mobile || '',
    email: fields.email || '',
    city: fields.city || fields.town || '',
    needs: fields.message || fields.comments || fields.whatcanwehelpwith || '',
  };
}

function mapWhatsAppMessages(payload, phoneNumberId) {
  if (payload?.object !== 'whatsapp_business_account' || !Array.isArray(payload.entry)) return [];
  const messages = [];
  for (const entry of payload.entry) {
    for (const change of Array.isArray(entry.changes) ? entry.changes : []) {
      const value = change?.value;
      if (change?.field !== 'messages' || String(value?.metadata?.phone_number_id || '') !== String(phoneNumberId)) continue;
      const contacts = new Map((Array.isArray(value.contacts) ? value.contacts : [])
        .filter(contact => contact?.wa_id)
        .map(contact => [String(contact.wa_id), contact]));
      for (const message of Array.isArray(value.messages) ? value.messages : []) {
        const eventId = String(message?.id || '').trim();
        const phone = String(message?.from || '').replace(/\D/g, '');
        if (!eventId || eventId.length > 100 || !/^\d{6,20}$/.test(phone)) continue;
        const type = String(message.type || 'unknown').slice(0, 30);
        const body = type === 'text' ? String(message.text?.body || '').trim() : `Incoming WhatsApp ${type} message`;
        messages.push({
          event_id: eventId,
          payload: {
            phone: `+${phone}`,
            name: String(contacts.get(phone)?.profile?.name || '').trim().slice(0, 150),
            message: body.slice(0, 8000),
            messageType: type,
            timestamp: String(message.timestamp || '').slice(0, 40),
            phoneNumberId: String(phoneNumberId),
          },
        });
      }
    }
  }
  return messages;
}

function normalizePhone(value) {
  return String(value || '').replace(/\D/g, '');
}

function sqlNormalizePhone(column) {
  return `REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(${column},'+',''),' ',''),'-',''),'(',''),')',''),'.','')`;
}

async function enqueueLeadgenNotifications(businessId, notifications) {
  const events = (Array.isArray(notifications) ? notifications : [])
    .map(notification => ({ event_id: String(notification?.leadgen_id || '').trim(), payload: notification }))
    .filter(notification => /^\d{1,100}$/.test(notification.event_id));
  return enqueueIntegrationEvents(businessId, 'meta', events);
}

async function enqueueWhatsAppMessages(businessId, messages) {
  return enqueueIntegrationEvents(businessId, 'whatsapp', messages);
}

async function enqueueIntegrationEvents(businessId, provider, events) {
  const ids = [];
  for (const event of events) {
    const eventId = String(event?.event_id || '').trim();
    if (!eventId || eventId.length > 100) continue;
    const result = await query(
      `INSERT INTO crm_integration_events (business_id,provider,event_id,payload_json,status)
       VALUES (?,?,?,?,'pending')
       ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)`,
      [businessId, provider, eventId, JSON.stringify(event.payload || {})]
    );
    if (result.insertId) ids.push(result.insertId);
  }
  if (ids.length) setImmediate(() => processIntegrationEvents(businessId, provider, ids).catch(error => {
    console.error(`${provider} lead processing failed:`, error.message);
  }));
  return ids.length;
}

async function fetchMetaLead(config, leadId) {
  const url = new URL(`https://graph.facebook.com/${config.graph_api_version}/${encodeURIComponent(leadId)}`);
  url.searchParams.set('fields', 'id,created_time,field_data,form_id,ad_id,campaign_id');
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${decrypt(config.page_access_token_encrypted)}` },
    signal: AbortSignal.timeout(15000),
  });
  let result;
  try { result = await response.json(); }
  catch { throw new Error(`Meta lead retrieval returned HTTP ${response.status} with invalid JSON`); }
  if (!response.ok) throw new Error(result?.error?.message || `Meta lead retrieval failed with HTTP ${response.status}`);
  return result;
}

async function matchExistingLead(client, businessId, contact) {
  const email = contact.email.toLowerCase();
  const phone = normalizePhone(contact.phone);
  if (!email && !phone) return null;
  const { rows } = await client.query(
    `SELECT id,stage FROM crm_leads
     WHERE business_id=? AND (
       (?<>'' AND LOWER(email)=?) OR
       (?<>'' AND ${sqlNormalizePhone('phone')}=?)
     )
     ORDER BY id DESC LIMIT 1`,
    [businessId, email, email, phone, phone]
  );
  return rows[0] || null;
}

async function saveMetaLead(businessId, event, config) {
  const { rows: savedAttributions } = await query(
    'SELECT lead_id FROM crm_lead_attributions WHERE business_id=? AND provider=? AND external_lead_id=?',
    [businessId, 'meta', event.event_id]
  );
  if (savedAttributions.length) return savedAttributions[0].lead_id;

  const lead = await fetchMetaLead(config, event.event_id);
  const webhookPayload = typeof event.payload_json === 'string'
    ? JSON.parse(event.payload_json)
    : event.payload_json || {};
  const contact = mapMetaLeadFields(lead.field_data);
  contact.email = contact.email.trim();
  contact.phone = contact.phone.trim();
  contact.name = contact.name.trim() || contact.email || contact.phone;
  if (!contact.name || (!contact.email && !contact.phone)) {
    throw new Error('Meta lead has no name, phone, or email fields; map a contact field on the Instant Form');
  }
  if (contact.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email)) {
    throw new Error('Meta lead contains an invalid email address');
  }
  if (contact.name.length > 150 || contact.email.length > 150 || contact.phone.length > 30 || contact.company.length > 150 || contact.city.length > 100) {
    throw new Error('Meta lead contact fields exceed CRM limits');
  }

  const source = 'Facebook / Instagram Lead Ads';
  const salesperson = await assignSalesperson(businessId, { city: contact.city, source });
  const followUpSql = await getAutomaticFollowUp(businessId);
  const details = {
    created_time: lead.created_time || null,
    form_id: lead.form_id || webhookPayload.form_id || null,
    ad_id: lead.ad_id || webhookPayload.ad_id || null,
    campaign_id: lead.campaign_id || webhookPayload.campaign_id || null,
  };
  const sourceDetail = `Meta form ${details.form_id || 'unknown'}${details.ad_id ? ` · ad ${details.ad_id}` : ''}`.slice(0, 180);
  const client = await getClient();
  try {
    await client.query('START TRANSACTION');
    const { rows: existingAttributions } = await client.query(
      'SELECT lead_id FROM crm_lead_attributions WHERE business_id=? AND provider=? AND external_lead_id=?',
      [businessId, 'meta', event.event_id]
    );
    if (existingAttributions.length) {
      await client.query('UPDATE crm_integration_events SET lead_id=?,status=?,processed_at=CURRENT_TIMESTAMP,processing_at=NULL,last_error=NULL WHERE id=?', [existingAttributions[0].lead_id, 'processed', event.id]);
      await client.query('COMMIT');
      return existingAttributions[0].lead_id;
    }

    const existingLead = await matchExistingLead(client, businessId, contact);
    let leadId;
    if (existingLead) {
      leadId = existingLead.id;
      await client.query(
        `INSERT INTO crm_lead_activities
         (business_id,lead_id,kind,outcome,discussion,stage_after,created_at)
         VALUES (?,?,'note','New Meta lead attribution',?,?,CURRENT_TIMESTAMP)`,
        [businessId, leadId, `A new Facebook / Instagram form was submitted (form ${details.form_id || 'unknown'}${details.ad_id ? `, ad ${details.ad_id}` : ''}).`, existingLead.stage]
      );
      await client.query(
        `UPDATE crm_leads SET salesperson=COALESCE(salesperson,?),next_follow_up=COALESCE(next_follow_up,?),next_action=COALESCE(next_action,?),updated_at=CURRENT_TIMESTAMP
         WHERE id=? AND business_id=?`,
        [salesperson, followUpSql, 'Follow up on new Meta lead', leadId, businessId]
      );
    } else {
      const { insertId } = await client.query(
        `INSERT INTO crm_leads
         (business_id,name,company,phone,email,city,needs,stage,source,source_detail,qualification_score,expected_revenue,win_chance,priority,salesperson,next_follow_up,next_action,created_by)
         VALUES (?,?,?,?,?,?,?,? ,?,?,0,0,10,'normal',?,?,?,NULL)`,
        [businessId, contact.name, contact.company || null, contact.phone || null, contact.email || null, contact.city || null, contact.needs || null, STAGE, source, sourceDetail, salesperson, followUpSql, 'Contact this Meta lead']
      );
      leadId = insertId;
      await client.query(
        'UPDATE crm_leads SET reference=? WHERE id=? AND business_id=?',
        [`LD-${String(leadId).padStart(6, '0')}`, leadId, businessId]
      );
    }
    await client.query(
      `INSERT INTO crm_lead_attributions
       (business_id,lead_id,provider,external_lead_id,form_id,ad_id,campaign_id,source_created_at,metadata_json)
       VALUES (?,?,'meta',?,?,?,?,?,?)`,
      [businessId, leadId, event.event_id, details.form_id, details.ad_id, details.campaign_id, lead.created_time || null, JSON.stringify(details)]
    );
    await client.query(
      'UPDATE crm_integration_events SET lead_id=?,status=?,processed_at=CURRENT_TIMESTAMP,processing_at=NULL,last_error=NULL WHERE id=?',
      [leadId, 'processed', event.id]
    );
    await client.query('COMMIT');
    return leadId;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function saveWhatsAppLead(businessId, event, config) {
  const payload = typeof event.payload_json === 'string' ? JSON.parse(event.payload_json) : event.payload_json || {};
  if (String(payload.phoneNumberId || '') !== String(config.phone_number_id)) {
    throw new Error('WhatsApp event does not match the configured phone number');
  }
  const phone = String(payload.phone || '').trim();
  const digits = normalizePhone(phone);
  const name = String(payload.name || '').trim() || phone;
  const message = String(payload.message || '').trim();
  if (!/^\d{6,20}$/.test(digits) || name.length > 150 || phone.length > 30 || message.length > 8000) {
    throw new Error('WhatsApp message has invalid lead contact fields');
  }

  const source = 'WhatsApp';
  const salesperson = await assignSalesperson(businessId, { city: '', source });
  const followUpSql = await getAutomaticFollowUp(businessId);
  const client = await getClient();
  try {
    await client.query('START TRANSACTION');
    await client.query('SELECT id FROM businesses WHERE id=? FOR UPDATE', [businessId]);
    const { rows: savedAttributions } = await client.query(
      'SELECT lead_id FROM crm_lead_attributions WHERE business_id=? AND provider=? AND external_lead_id=?',
      [businessId, 'whatsapp', event.event_id]
    );
    if (savedAttributions.length) {
      await client.query('UPDATE crm_integration_events SET lead_id=?,status=?,processed_at=CURRENT_TIMESTAMP,processing_at=NULL,last_error=NULL WHERE id=?', [savedAttributions[0].lead_id, 'processed', event.id]);
      await client.query('COMMIT');
      return savedAttributions[0].lead_id;
    }

    const existingLead = await matchExistingLead(client, businessId, { phone, email: '' });
    let leadId;
    if (existingLead) {
      leadId = existingLead.id;
      await client.query(
        `INSERT INTO crm_lead_activities
         (business_id,lead_id,kind,direction,outcome,discussion,stage_after,created_at)
         VALUES (?,?,'message','inbound','WhatsApp message received',?,?,CURRENT_TIMESTAMP)`,
        [businessId, leadId, message || `Incoming WhatsApp ${payload.messageType || 'message'}`, existingLead.stage]
      );
      await client.query(
        `UPDATE crm_leads SET salesperson=COALESCE(salesperson,?),next_follow_up=COALESCE(next_follow_up,?),next_action=COALESCE(next_action,?),updated_at=CURRENT_TIMESTAMP
         WHERE id=? AND business_id=?`,
        [salesperson, followUpSql, 'Reply to new WhatsApp inquiry', leadId, businessId]
      );
    } else {
      const needs = message || `Incoming WhatsApp ${payload.messageType || 'message'}`;
      const { insertId } = await client.query(
        `INSERT INTO crm_leads
         (business_id,name,company,phone,email,city,needs,stage,source,source_detail,qualification_score,expected_revenue,win_chance,priority,salesperson,next_follow_up,next_action,created_by)
         VALUES (?,?,?,?,?,?,?,? ,?,?,0,0,10,'normal',?,?,?,NULL)`,
        [businessId, name, null, phone, null, null, needs, STAGE, source, 'WhatsApp Business Platform', salesperson, followUpSql, 'Reply to new WhatsApp inquiry']
      );
      leadId = insertId;
      await client.query('UPDATE crm_leads SET reference=? WHERE id=? AND business_id=?', [`LD-${String(leadId).padStart(6, '0')}`, leadId, businessId]);
    }
    const metadata = { phoneNumberId: payload.phoneNumberId, messageType: payload.messageType || null, timestamp: payload.timestamp || null };
    await client.query(
      `INSERT INTO crm_lead_attributions
       (business_id,lead_id,provider,external_lead_id,metadata_json)
       VALUES (?,?,'whatsapp',?,?)`,
      [businessId, leadId, event.event_id, JSON.stringify(metadata)]
    );
    await client.query(
      'UPDATE crm_integration_events SET lead_id=?,status=?,processed_at=CURRENT_TIMESTAMP,processing_at=NULL,last_error=NULL WHERE id=?',
      [leadId, 'processed', event.id]
    );
    await client.query('COMMIT');
    return leadId;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function processIntegrationEvents(businessId, provider, eventIds) {
  const filter = Array.isArray(eventIds) && eventIds.length
    ? `AND id IN (${eventIds.map(() => '?').join(',')})`
    : '';
  const { rows: events } = await query(
    `SELECT * FROM crm_integration_events
     WHERE business_id=? AND provider=? AND attempts<? AND next_attempt_at<=CURRENT_TIMESTAMP
       AND (status IN ('pending','failed') OR (status='processing' AND processing_at<=DATE_SUB(CURRENT_TIMESTAMP,INTERVAL 5 MINUTE))) ${filter}
     ORDER BY id LIMIT 20`,
    [businessId, provider, MAX_ATTEMPTS, ...(eventIds?.length ? eventIds : [])]
  );
  for (const event of events) {
    const claim = await query(
      `UPDATE crm_integration_events SET status='processing',processing_at=CURRENT_TIMESTAMP,attempts=attempts+1
       WHERE id=? AND attempts<? AND next_attempt_at<=CURRENT_TIMESTAMP
       AND (status IN ('pending','failed') OR (status='processing' AND processing_at<=DATE_SUB(CURRENT_TIMESTAMP,INTERVAL 5 MINUTE)))`,
      [event.id, MAX_ATTEMPTS]
    );
    if (!claim.rowCount) continue;
    try {
      if (provider === 'meta') {
        const { rows } = await query('SELECT * FROM meta_integration_configs WHERE business_id=? AND enabled=1', [businessId]);
        if (!rows[0]) throw new Error('Meta integration is not configured or enabled');
        await saveMetaLead(businessId, event, rows[0]);
      } else if (provider === 'whatsapp') {
        const { rows } = await query('SELECT * FROM whatsapp_integration_configs WHERE business_id=? AND enabled=1', [businessId]);
        if (!rows[0]) throw new Error('WhatsApp integration is not configured or enabled');
        await saveWhatsAppLead(businessId, event, rows[0]);
      } else {
        throw new Error(`Unsupported CRM lead provider: ${provider}`);
      }
    } catch (error) {
      const attempts = Number(event.attempts) + 1;
      const delaySeconds = Math.min(60 * (2 ** (attempts - 1)), 3600);
      const retryAt = new Date(Date.now() + delaySeconds * 1000);
      await query(
        `UPDATE crm_integration_events SET status='failed',processing_at=NULL,last_error=?,next_attempt_at=?
         WHERE id=?`,
        [String(error.message || 'Meta lead processing failed').slice(0, 1000), retryAt.toISOString().slice(0, 19).replace('T', ' '), event.id]
      );
      console.error(`${provider} lead event ${event.id} for business ${businessId} failed (attempt ${attempts}/${MAX_ATTEMPTS}):`, error.message);
    }
  }
}

async function processMetaLeadEvents(businessId, eventIds) {
  return processIntegrationEvents(businessId, 'meta', eventIds);
}

let workerStarted = false;
async function processDueMetaLeadEvents() {
  const { rows } = await query(
    `SELECT DISTINCT business_id,provider FROM crm_integration_events
     WHERE provider IN ('meta','whatsapp') AND attempts<? AND next_attempt_at<=CURRENT_TIMESTAMP
       AND (status IN ('pending','failed') OR (status='processing' AND processing_at<=DATE_SUB(CURRENT_TIMESTAMP,INTERVAL 5 MINUTE)))
     ORDER BY business_id,provider LIMIT 40`,
    [MAX_ATTEMPTS]
  );
  for (const row of rows) await processIntegrationEvents(row.business_id, row.provider);
}

function startMetaLeadWorker() {
  if (workerStarted) return;
  workerStarted = true;
  const run = () => processDueMetaLeadEvents().catch(error => console.error('Meta lead queue polling failed:', error.message));
  const timer = setInterval(run, 10_000);
  timer.unref();
  run();
}

module.exports = {
  safeEqual,
  verifyMetaSignature,
  mapMetaLeadFields,
  mapWhatsAppMessages,
  enqueueLeadgenNotifications,
  enqueueWhatsAppMessages,
  processMetaLeadEvents,
  processIntegrationEvents,
  processDueMetaLeadEvents,
  startMetaLeadWorker,
};
