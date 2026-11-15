const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { mapMetaLeadFields, mapWhatsAppMessages, verifyMetaSignature } = require('../src/services/metaLeadIntegration');
const { assertAccess, moduleFor } = require('../src/utils/accessPolicy');
const { formatFollowUpDateTime, validateFollowUpDelayMinutes } = require('../src/services/crmFollowUp');

test('verifies Meta webhook signatures against the raw request body', () => {
  const body = Buffer.from('{"object":"page","entry":[]}');
  const secret = 'test-secret';
  const signature = `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;

  assert.equal(verifyMetaSignature(body, signature, secret), true);
  assert.equal(verifyMetaSignature(body, signature, 'wrong-secret'), false);
  assert.equal(verifyMetaSignature(body, null, secret), false);
  assert.equal(verifyMetaSignature(Buffer.from('different body'), signature, secret), false);
});

test('maps common Meta form fields without assuming a single question naming convention', () => {
  assert.deepEqual(mapMetaLeadFields([
    { name: 'first_name', values: ['Amina'] },
    { name: 'last_name', values: ['Njeri'] },
    { name: 'phone_number', values: ['+254 700 000 000'] },
    { name: 'email', values: ['amina@example.com'] },
    { name: 'company_name', values: ['Example Ltd'] },
  ]), {
    name: 'Amina Njeri',
    company: 'Example Ltd',
    phone: '+254 700 000 000',
    email: 'amina@example.com',
    city: '',
    needs: '',
  });
});

test('maps inbound WhatsApp messages only for the configured phone number', () => {
  const messages = mapWhatsAppMessages({
    object: 'whatsapp_business_account',
    entry: [{ changes: [
      { field: 'messages', value: { metadata: { phone_number_id: '12345' }, contacts: [{ wa_id: '254700000000', profile: { name: 'Amina' } }], messages: [{ id: 'wamid.1', from: '254700000000', type: 'text', text: { body: 'Need a quotation' } }] } },
      { field: 'messages', value: { metadata: { phone_number_id: '99999' }, messages: [{ id: 'wamid.2', from: '254700000001', type: 'text', text: { body: 'Not this business' } }] } },
    ] }],
  }, '12345');
  assert.deepEqual(messages, [{
    event_id: 'wamid.1',
    payload: {
      phone: '+254700000000',
      name: 'Amina',
      message: 'Need a quotation',
      messageType: 'text',
      timestamp: '',
      phoneNumberId: '12345',
    },
  }]);
});

test('supports the configured one-hour and one-day first follow-up intervals', () => {
  const now = new Date('2026-11-13T12:00:00.000Z');
  assert.equal(formatFollowUpDateTime(60, now), '2026-11-13 13:00:00');
  assert.equal(formatFollowUpDateTime(1440, now), '2026-11-14 12:00:00');
  assert.throws(() => validateFollowUpDelayMinutes(30), /one hour or one day/);
});

test('routes inbound lead and CRM summary APIs through their expected permissions', () => {
  assert.equal(moduleFor('/api/integrations/meta/config'), 'integrations');
  assert.equal(moduleFor('/api/integrations/whatsapp/config'), 'integrations');
  assert.equal(moduleFor('/api/crm/leads/recent'), 'customers');
  const permissions = { integrations: { view: 'all', create: true, update: true, delete: true, payments: false, price: false, discount: false, export: false } };
  assert.doesNotThrow(() => assertAccess({
    owner: true,
    plan: { name: 'Test', modules: ['integrations'] },
    permissions,
  }, '/integrations/meta/config', 'get'));
});
