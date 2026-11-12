const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { mapMetaLeadFields, verifyMetaSignature } = require('../src/services/metaLeadIntegration');
const { assertAccess, moduleFor } = require('../src/utils/accessPolicy');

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

test('routes Meta integration settings through the integrations permission', () => {
  assert.equal(moduleFor('/api/integrations/meta/config'), 'integrations');
  const permissions = { integrations: { view: 'all', create: true, update: true, delete: true, payments: false, price: false, discount: false, export: false } };
  assert.doesNotThrow(() => assertAccess({
    owner: true,
    plan: { name: 'Test', modules: ['integrations'] },
    permissions,
  }, '/integrations/meta/config', 'get'));
});
