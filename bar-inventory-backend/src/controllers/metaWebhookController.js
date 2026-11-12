const { query } = require('../config/db');
const { decrypt } = require('../utils/secrets');
const { safeEqual, verifyMetaSignature, enqueueLeadgenNotifications } = require('../services/metaLeadIntegration');

exports.verify = async (req, res, next) => {
  try {
    const businessId = Number(req.params.businessId);
    if (!Number.isSafeInteger(businessId) || businessId < 1) return res.sendStatus(404);
    const { rows } = await query('SELECT verify_token_encrypted,enabled FROM meta_integration_configs WHERE business_id=?', [businessId]);
    const config = rows[0];
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    if (mode === 'subscribe' && challenge && config?.verify_token_encrypted && safeEqual(String(token || ''), decrypt(config.verify_token_encrypted))) {
      return res.status(200).type('text/plain').send(String(challenge));
    }
    return res.sendStatus(403);
  } catch (error) { next(error); }
};

exports.receive = async (req, res, next) => {
  try {
    const businessId = Number(req.params.businessId);
    if (!Number.isSafeInteger(businessId) || businessId < 1) return res.sendStatus(404);
    const rawBody = req.body;
    if (!Buffer.isBuffer(rawBody)) return res.status(400).json({ message: 'Expected a raw Meta webhook payload' });
    const { rows } = await query('SELECT page_id,app_secret_encrypted,enabled FROM meta_integration_configs WHERE business_id=?', [businessId]);
    const config = rows[0];
    if (!config?.enabled || !config.app_secret_encrypted) return res.sendStatus(404);
    if (!verifyMetaSignature(rawBody, req.get('x-hub-signature-256'), decrypt(config.app_secret_encrypted))) {
      return res.status(401).json({ message: 'Invalid Meta webhook signature' });
    }
    let payload;
    try { payload = JSON.parse(rawBody.toString('utf8')); }
    catch { return res.status(400).json({ message: 'Invalid Meta webhook JSON' }); }
    if (payload.object !== 'page' || !Array.isArray(payload.entry)) {
      return res.status(400).json({ message: 'Unsupported Meta webhook payload' });
    }
    const notifications = payload.entry.flatMap(entry => {
      if (String(entry.id) !== String(config.page_id) || !Array.isArray(entry.changes)) return [];
      return entry.changes
        .filter(change => change.field === 'leadgen')
        .map(change => change.value)
        .filter(value => value && String(value.page_id || entry.id) === String(config.page_id));
    });
    await enqueueLeadgenNotifications(businessId, notifications);
    res.status(200).json({ received: true });
  } catch (error) { next(error); }
};
