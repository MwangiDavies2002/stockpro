const { query } = require('../config/db');
const { decrypt } = require('../utils/secrets');

const GRAPH_API_VERSION = 'v23.0';
const DIGEST_HOUR = 21; // 9pm server time

function pad(n) { return String(n).padStart(2, '0'); }

function localDateKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function localDayBounds(d = new Date()) {
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start, end };
}

function formatTime(value) {
  const d = value instanceof Date ? value : new Date(String(value).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

async function resolveRecipient(businessId, digestPhone) {
  if (digestPhone) return digestPhone;
  const { rows } = await query(
    'SELECT phone FROM users WHERE business_id=? AND is_owner=1 AND active=1 AND phone IS NOT NULL AND phone<>"" ORDER BY id LIMIT 1',
    [businessId]
  );
  return rows[0]?.phone || null;
}

function normalizeMsisdn(phone) {
  const digits = String(phone || '').replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) return digits.slice(1);
  if (digits.startsWith('0')) return `254${digits.slice(1)}`;
  return digits;
}

async function buildDigestMessage(businessId) {
  const now = new Date();
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const { start: dayStart, end: dayEnd } = localDayBounds(tomorrow);
  const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

  const { rows: tomorrowLeads } = await query(
    `SELECT name,company,phone,next_follow_up,next_action,stage FROM crm_leads
     WHERE business_id=? AND next_follow_up IS NOT NULL AND next_follow_up>=? AND next_follow_up<? AND stage NOT IN ('won','lost')
     ORDER BY next_follow_up`,
    [businessId, fmt(dayStart), fmt(dayEnd)]
  );
  const { rows: overdueLeads } = await query(
    `SELECT name,company,phone,next_follow_up,next_action,stage FROM crm_leads
     WHERE business_id=? AND next_follow_up IS NOT NULL AND next_follow_up<? AND stage NOT IN ('won','lost')
     ORDER BY next_follow_up LIMIT 10`,
    [businessId, fmt(dayStart)]
  );

  if (!tomorrowLeads.length && !overdueLeads.length) return null;

  const lines = [`*Follow-ups for tomorrow (${tomorrow.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })})*`];
  if (tomorrowLeads.length) {
    tomorrowLeads.forEach((l, i) => {
      lines.push(`${i + 1}. ${l.company || l.name} - ${formatTime(l.next_follow_up)}${l.phone ? ` - ${l.phone}` : ''}${l.next_action ? ` - ${l.next_action}` : ''}`);
    });
  } else {
    lines.push('No follow-ups scheduled for tomorrow.');
  }
  if (overdueLeads.length) {
    lines.push('', '*Still pending from earlier:*');
    overdueLeads.forEach((l) => {
      lines.push(`- ${l.company || l.name}${l.phone ? ` (${l.phone})` : ''}${l.next_action ? ` - ${l.next_action}` : ''}`);
    });
  }
  return lines.join('\n');
}

async function sendWhatsAppText(config, toPhone, text) {
  if (!config?.phone_number_id || !config?.access_token_encrypted) {
    throw new Error('WhatsApp sending is not configured (need phone number ID and access token)');
  }
  const url = new URL(`https://graph.facebook.com/${GRAPH_API_VERSION}/${config.phone_number_id}/messages`);
  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${decrypt(config.access_token_encrypted)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: normalizeMsisdn(toPhone), type: 'text', text: { preview_url: false, body: text } }),
    signal: AbortSignal.timeout(20000),
  });
  let result;
  try { result = await response.json(); } catch { throw new Error(`WhatsApp send returned HTTP ${response.status} with invalid JSON`); }
  if (!response.ok) throw new Error(result?.error?.message || `WhatsApp send failed with HTTP ${response.status}`);
  return result;
}

async function runDailyDigestSweep(now = new Date()) {
  if (now.getHours() < DIGEST_HOUR) return;
  const today = localDateKey(now);
  const { rows: configs } = await query(
    `SELECT c.business_id,c.phone_number_id,c.access_token_encrypted,c.digest_phone,c.digest_sent_on,b.name business_name
     FROM whatsapp_integration_configs c JOIN businesses b ON b.id=c.business_id
     WHERE c.digest_enabled=1 AND c.access_token_encrypted IS NOT NULL AND (c.digest_sent_on IS NULL OR c.digest_sent_on<?)`,
    [today]
  );
  for (const config of configs) {
    try {
      const recipient = await resolveRecipient(config.business_id, config.digest_phone);
      if (!recipient) throw new Error('No digest recipient phone number (save one in API Center or set the owner user phone)');
      const message = await buildDigestMessage(config.business_id);
      if (message) await sendWhatsAppText(config, recipient, message);
      await query('UPDATE whatsapp_integration_configs SET digest_sent_on=? WHERE business_id=?', [today, config.business_id]);
      console.log(`[crm-digest] ${config.business_name}: daily follow-up digest sent`);
    } catch (error) {
      console.error(`[crm-digest] ${config.business_name}: ${error.message}`);
    }
  }
}

function startDailyDigestWorker() {
  const tick = () => runDailyDigestSweep().catch(error => console.error('[crm-digest] sweep failed:', error.message));
  setInterval(tick, 60 * 1000);
  setImmediate(tick);
}

module.exports = { buildDigestMessage, runDailyDigestSweep, sendWhatsAppText, startDailyDigestWorker, normalizeMsisdn };
