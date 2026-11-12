const { safeEqual, processDueMetaLeadEvents } = require('../services/metaLeadIntegration');

exports.run = async (req, res, next) => {
  try {
    const secret = process.env.CRON_SECRET;
    if (!secret) return res.status(503).json({ message: 'CRON_SECRET is not configured' });
    const authorization = req.get('authorization') || '';
    if (!safeEqual(authorization, `Bearer ${secret}`)) return res.sendStatus(401);
    await processDueMetaLeadEvents();
    res.json({ processed: true });
  } catch (error) { next(error); }
};
