const crypto = require('node:crypto');
const { query } = require('../config/db');
const { getBusinessId } = require('../utils/tenant');
const { encrypt, decrypt } = require('../utils/secrets');

function assertAdmin(req) {
  if (!req.user?.is_owner && req.user?.role !== 'admin') {
    throw Object.assign(new Error('Only the business owner or an administrator can manage integrations'), { status: 403 });
  }
}

function publicConfig(req, config) {
  const baseUrl = (process.env.PUBLIC_API_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
  const businessId = getBusinessId(req);
  return {
    appId: config?.app_id || '',
    pageId: config?.page_id || '',
    graphApiVersion: config?.graph_api_version || 'v23.0',
    enabled: Boolean(config?.enabled),
    appSecretConfigured: Boolean(config?.app_secret_encrypted),
    pageAccessTokenConfigured: Boolean(config?.page_access_token_encrypted),
    verifyTokenConfigured: Boolean(config?.verify_token_encrypted),
    webhookUrl: `${baseUrl}/api/integrations/meta/webhook/${businessId}`,
    updatedAt: config?.updated_at || null,
  };
}

function publicWhatsAppConfig(req, config) {
  const baseUrl = (process.env.PUBLIC_API_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
  const businessId = getBusinessId(req);
  return {
    phoneNumberId: config?.phone_number_id || '',
    enabled: Boolean(config?.enabled),
    appSecretConfigured: Boolean(config?.app_secret_encrypted),
    verifyTokenConfigured: Boolean(config?.verify_token_encrypted),
    accessTokenConfigured: Boolean(config?.access_token_encrypted),
    digestEnabled: Boolean(config?.digest_enabled),
    digestPhone: config?.digest_phone || '',
    lastDigestSentOn: config?.digest_sent_on || null,
    webhookUrl: `${baseUrl}/api/integrations/whatsapp/webhook/${businessId}`,
    updatedAt: config?.updated_at || null,
  };
}

exports.getMetaConfig = async (req, res, next) => {
  try {
    assertAdmin(req);
    const businessId = getBusinessId(req);
    const { rows } = await query('SELECT * FROM meta_integration_configs WHERE business_id=?', [businessId]);
    res.json(publicConfig(req, rows[0]));
  } catch (error) { next(error); }
};

exports.saveMetaConfig = async (req, res, next) => {
  try {
    assertAdmin(req);
    const body = req.body || {};
    const appId = String(body.appId || '').trim();
    const pageId = String(body.pageId || '').trim();
    const graphApiVersion = String(body.graphApiVersion || 'v23.0').trim();
    const enabled = body.enabled === true;
    const appSecret = typeof body.appSecret === 'string' ? body.appSecret.trim() : '';
    const pageAccessToken = typeof body.pageAccessToken === 'string' ? body.pageAccessToken.trim() : '';
    const verifyToken = typeof body.verifyToken === 'string' ? body.verifyToken.trim() : '';
    if (!/^\d{1,40}$/.test(appId) || !/^\d{1,40}$/.test(pageId)) {
      return res.status(400).json({ message: 'Enter valid Meta App ID and Facebook Page ID values' });
    }
    if (!/^v\d{1,3}\.\d{1,2}$/.test(graphApiVersion)) {
      return res.status(400).json({ message: 'Enter a Graph API version such as v23.0' });
    }
    if (appSecret.length > 500 || pageAccessToken.length > 4000 || verifyToken.length > 200) {
      return res.status(400).json({ message: 'One or more Meta credentials are too long' });
    }
    const businessId = getBusinessId(req);
    const { rows: previousRows } = await query('SELECT * FROM meta_integration_configs WHERE business_id=?', [businessId]);
    const previous = previousRows[0];
    if (enabled && (!(appSecret || previous?.app_secret_encrypted) ||
        !(pageAccessToken || previous?.page_access_token_encrypted) ||
        !(verifyToken || previous?.verify_token_encrypted))) {
      return res.status(400).json({ message: 'Save the App Secret, Page Access Token, and Webhook Verify Token before enabling Meta leads' });
    }
    await query(
      `INSERT INTO meta_integration_configs
       (business_id,app_id,page_id,graph_api_version,app_secret_encrypted,page_access_token_encrypted,verify_token_encrypted,enabled,updated_by)
       VALUES (?,?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE app_id=VALUES(app_id),page_id=VALUES(page_id),graph_api_version=VALUES(graph_api_version),
       app_secret_encrypted=COALESCE(VALUES(app_secret_encrypted),app_secret_encrypted),
       page_access_token_encrypted=COALESCE(VALUES(page_access_token_encrypted),page_access_token_encrypted),
       verify_token_encrypted=COALESCE(VALUES(verify_token_encrypted),verify_token_encrypted),
       enabled=VALUES(enabled),updated_by=VALUES(updated_by),updated_at=CURRENT_TIMESTAMP`,
      [businessId, appId, pageId, graphApiVersion, encrypt(appSecret), encrypt(pageAccessToken), encrypt(verifyToken), enabled ? 1 : 0, req.user.id]
    );
    const { rows } = await query('SELECT * FROM meta_integration_configs WHERE business_id=?', [businessId]);
    res.json({ message: 'Meta integration settings saved', config: publicConfig(req, rows[0]) });
  } catch (error) { next(error); }
};

exports.generateVerifyToken = async (req, res, next) => {
  try {
    assertAdmin(req);
    const token = crypto.randomBytes(32).toString('hex');
    res.json({ verifyToken: token });
  } catch (error) { next(error); }
};

exports.testMetaConfig = async (req, res, next) => {
  try {
    assertAdmin(req);
    const businessId = getBusinessId(req);
    const { rows } = await query('SELECT page_id,graph_api_version,page_access_token_encrypted FROM meta_integration_configs WHERE business_id=?', [businessId]);
    const config = rows[0];
    if (!config?.page_id || !config.page_access_token_encrypted) {
      return res.status(400).json({ message: 'Save a Facebook Page ID and Page Access Token first' });
    }
    const url = new URL(`https://graph.facebook.com/${config.graph_api_version}/${encodeURIComponent(config.page_id)}`);
    url.searchParams.set('fields', 'id,name');
    url.searchParams.set('access_token', decrypt(config.page_access_token_encrypted));
    const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
    const result = await response.json();
    if (!response.ok) {
      return res.status(400).json({ message: result?.error?.message || 'Meta rejected the Page credentials' });
    }
    res.json({ message: 'Meta connection successful', page: { id: result.id, name: result.name } });
  } catch (error) { next(error); }
};

exports.subscribeMetaPage = async (req, res, next) => {
  try {
    assertAdmin(req);
    const businessId = getBusinessId(req);
    const { rows } = await query('SELECT page_id,graph_api_version,page_access_token_encrypted FROM meta_integration_configs WHERE business_id=?', [businessId]);
    const config = rows[0];
    if (!config?.page_id || !config.page_access_token_encrypted) {
      return res.status(400).json({ message: 'Save a Facebook Page ID and Page Access Token first' });
    }
    const url = new URL(`https://graph.facebook.com/${config.graph_api_version}/${encodeURIComponent(config.page_id)}/subscribed_apps`);
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${decrypt(config.page_access_token_encrypted)}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ subscribed_fields: 'leadgen' }),
      signal: AbortSignal.timeout(10000),
    });
    const result = await response.json();
    if (!response.ok || result.success !== true) {
      return res.status(400).json({ message: result?.error?.message || 'Meta could not subscribe this Page to leadgen events' });
    }
    res.json({ message: 'Facebook Page subscribed to leadgen events' });
  } catch (error) { next(error); }
};

exports.getMetaEvents = async (req, res, next) => {
  try {
    assertAdmin(req);
    const { rows } = await query(
      `SELECT id,event_id,status,attempts,last_error,lead_id,received_at,processed_at
       FROM crm_integration_events WHERE business_id=? AND provider='meta'
       ORDER BY id DESC LIMIT 20`,
      [getBusinessId(req)]
    );
    res.json(rows);
  } catch (error) { next(error); }
};

exports.getWhatsAppConfig = async (req, res, next) => {
  try {
    assertAdmin(req);
    const { rows } = await query('SELECT * FROM whatsapp_integration_configs WHERE business_id=?', [getBusinessId(req)]);
    res.json(publicWhatsAppConfig(req, rows[0]));
  } catch (error) { next(error); }
};

exports.saveWhatsAppConfig = async (req, res, next) => {
  try {
    assertAdmin(req);
    const body = req.body || {};
    const phoneNumberId = String(body.phoneNumberId || '').trim();
    const appSecret = typeof body.appSecret === 'string' ? body.appSecret.trim() : '';
    const verifyToken = typeof body.verifyToken === 'string' ? body.verifyToken.trim() : '';
    const accessToken = typeof body.accessToken === 'string' ? body.accessToken.trim() : '';
    const digestEnabled = body.digestEnabled === true;
    const digestPhone = String(body.digestPhone || '').trim();
    const enabled = body.enabled === true;
    if (!/^\d{1,80}$/.test(phoneNumberId)) {
      return res.status(400).json({ message: 'Enter the numeric WhatsApp Business phone number ID' });
    }
    if (appSecret.length > 500 || verifyToken.length > 200 || accessToken.length > 1000) {
      return res.status(400).json({ message: 'One or more WhatsApp credentials are too long' });
    }
    if (digestPhone && !/^\+?[\d\s-]{7,20}$/.test(digestPhone)) {
      return res.status(400).json({ message: 'Enter a valid WhatsApp number for the daily digest (e.g. 0712345678)' });
    }
    if (digestEnabled && !accessToken && !(await hasStoredAccessToken(getBusinessId(req)))) {
      return res.status(400).json({ message: 'Save the WhatsApp access token before enabling the daily digest' });
    }
    const businessId = getBusinessId(req);
    const { rows } = await query('SELECT * FROM whatsapp_integration_configs WHERE business_id=?', [businessId]);
    const previous = rows[0];
    if (enabled && (!(appSecret || previous?.app_secret_encrypted) || !(verifyToken || previous?.verify_token_encrypted))) {
      return res.status(400).json({ message: 'Save the Meta App Secret and WhatsApp Webhook Verify Token before enabling WhatsApp leads' });
    }
    await query(
      `INSERT INTO whatsapp_integration_configs
       (business_id,phone_number_id,app_secret_encrypted,verify_token_encrypted,access_token_encrypted,digest_enabled,digest_phone,enabled,updated_by)
       VALUES (?,?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE phone_number_id=VALUES(phone_number_id),
       app_secret_encrypted=COALESCE(VALUES(app_secret_encrypted),app_secret_encrypted),
       verify_token_encrypted=COALESCE(VALUES(verify_token_encrypted),verify_token_encrypted),
       access_token_encrypted=COALESCE(VALUES(access_token_encrypted),access_token_encrypted),
       digest_enabled=VALUES(digest_enabled),
       digest_phone=VALUES(digest_phone),
       enabled=VALUES(enabled),updated_by=VALUES(updated_by),updated_at=CURRENT_TIMESTAMP`,
      [businessId, phoneNumberId, encrypt(appSecret), encrypt(verifyToken), encrypt(accessToken), digestEnabled ? 1 : 0, digestPhone || null, enabled ? 1 : 0, req.user.id]
    );
    const { rows: saved } = await query('SELECT * FROM whatsapp_integration_configs WHERE business_id=?', [businessId]);
    res.json({ message: 'WhatsApp lead integration settings saved', config: publicWhatsAppConfig(req, saved[0]) });
  } catch (error) { next(error); }
};

async function hasStoredAccessToken(businessId) {
  const { rows } = await query('SELECT access_token_encrypted FROM whatsapp_integration_configs WHERE business_id=?', [businessId]);
  return Boolean(rows[0]?.access_token_encrypted);
}

exports.sendTestDigest = async (req, res, next) => {
  try {
    assertAdmin(req);
    const businessId = getBusinessId(req);
    const { rows } = await query('SELECT * FROM whatsapp_integration_configs WHERE business_id=?', [businessId]);
    const config = rows[0];
    if (!config?.phone_number_id || !config?.access_token_encrypted) {
      return res.status(400).json({ message: 'Save the WhatsApp phone number ID and access token first' });
    }
    const digest = require('../services/crmDigest');
    const to = config.digest_phone || await resolveOwnerPhone(businessId);
    if (!to) return res.status(400).json({ message: 'Set a digest WhatsApp number or add a phone to the owner user account' });
    const message = await digest.buildDigestMessage(businessId);
    const text = message || 'StockPro test: no follow-ups are scheduled for tomorrow. The 9pm digest will list any leads you schedule.';
    await digest.sendWhatsAppText(config, to, text);
    res.json({ message: `Test digest sent to ${to}` });
  } catch (error) { next(error); }
};

async function resolveOwnerPhone(businessId) {
  const { rows } = await query('SELECT phone FROM users WHERE business_id=? AND is_owner=1 AND active=1 AND phone IS NOT NULL AND phone<>"" ORDER BY id LIMIT 1', [businessId]);
  return rows[0]?.phone || null;
}

exports.getWhatsAppEvents = async (req, res, next) => {
  try {
    assertAdmin(req);
    const { rows } = await query(
      `SELECT id,event_id,status,attempts,last_error,lead_id,received_at,processed_at
       FROM crm_integration_events WHERE business_id=? AND provider='whatsapp'
       ORDER BY id DESC LIMIT 20`,
      [getBusinessId(req)]
    );
    res.json(rows);
  } catch (error) { next(error); }
};
