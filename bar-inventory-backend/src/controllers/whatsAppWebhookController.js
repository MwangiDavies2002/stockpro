const { query } = require('../config/db');
const { decrypt } = require('../utils/secrets');
const { safeEqual, verifyMetaSignature, mapWhatsAppMessages, enqueueWhatsAppMessages } = require('../services/metaLeadIntegration');

exports.verify = async (req, res, next) => {
  try {
    const businessId = Number(req.params.businessId);
    if (!Number.isSafeInteger(businessId) || businessId < 1) return res.sendStatus(404);
    const { rows } = await query('SELECT verify_token_encrypted FROM whatsapp_integration_configs WHERE business_id=?', [businessId]);
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    if (mode === 'subscribe' && challenge && rows[0]?.verify_token_encrypted && safeEqual(String(token || ''), decrypt(rows[0].verify_token_encrypted))) {
      return res.status(200).type('text/plain').send(String(challenge));
    }
    return res.sendStatus(403);
  } catch (error) { next(error); }
};

exports.receive = async (req, res, next) => {
  try {
    const businessId = Number(req.params.businessId);
    if (!Number.isSafeInteger(businessId) || businessId < 1) return res.sendStatus(404);
    if (!Buffer.isBuffer(req.body)) return res.status(400).json({ message: 'Expected a raw WhatsApp webhook payload' });
    const { rows } = await query('SELECT phone_number_id,app_secret_encrypted,enabled FROM whatsapp_integration_configs WHERE business_id=?', [businessId]);
    const config = rows[0];
    if (!config?.enabled || !config.app_secret_encrypted) return res.sendStatus(404);
    if (!verifyMetaSignature(req.body, req.get('x-hub-signature-256'), decrypt(config.app_secret_encrypted))) {
      return res.status(401).json({ message: 'Invalid WhatsApp webhook signature' });
    }
    let payload;
    try { payload = JSON.parse(req.body.toString('utf8')); }
    catch { return res.status(400).json({ message: 'Invalid WhatsApp webhook JSON' }); }
    if (payload.object !== 'whatsapp_business_account' || !Array.isArray(payload.entry)) {
      return res.status(400).json({ message: 'Unsupported WhatsApp webhook payload' });
    }
    await enqueueWhatsAppMessages(businessId, mapWhatsAppMessages(payload, config.phone_number_id));
    res.status(200).json({ received: true });
  } catch (error) { next(error); }
};
