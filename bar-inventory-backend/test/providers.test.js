const {test}=require('node:test');
const assert=require('node:assert/strict');
process.env.ETIMS_ENCRYPTION_KEY='ab'.repeat(32);
process.env.MPESA_ENCRYPTION_KEY='cd'.repeat(32);
const {encrypt,decrypt,encryptMpesa,decryptMpesa}=require('../src/utils/secrets');
const {buildPayload}=require('../src/services/etims');
test('KRA payload reconciles inclusive totals, discounts and payment method',()=>{
  const settings={etims_initialized:1,etims_password_encrypted:encrypt('test-only-key'),kra_pin:'P000000000A',etims_branch_id:'00',name:'Audit'};
  const doc={id:1,created_by:1,type:'invoice',reference_no:'AUDIT',document_date:'2026-10-14',payment_method:'mpesa',subtotal:180,tax_total:28.8,total:208.8};
  const item={item_name:'Parts',quantity:2,unit_price:100,discount_percent:10,discount_amount:20,tax_percent:16,tax_amount:28.8,line_total:208.8,etims_item_code:'AUDIT',etims_class_code:'123',etims_tax_category:'B',etims_qty_unit:'U',etims_pkg_unit:'NT'};
  const payload=buildPayload(settings,doc,[item],1);
  assert.equal(payload.pmtTyCd,'06');assert.equal(payload.invcNo,1);assert.equal(payload.totAmt,208.8);
  assert.equal(payload.taxblAmtB,208.8);assert.equal(payload.taxAmtB,28.8);
  assert.equal(payload.itemList[0].splyAmt,232);assert.equal(payload.itemList[0].dcAmt,23.2);
  assert.equal(payload.itemList[0].totAmt,payload.totAmt);assert.equal(payload.receipt.prchrAcptcYn,'N');
  assert.throws(()=>buildPayload(settings,doc,[{...item,etims_item_code:null}],1),/Map KRA/);
  assert.throws(()=>buildPayload({...settings,etims_initialized:0},doc,[item],1),/Initialize/);
});
test('Integration secrets round-trip encrypted and detect tampering',()=>{
  const value=encrypt('test-only-secret');assert.ok(!value.includes('test-only-secret'));assert.equal(decrypt(value),'test-only-secret');
  const parts=value.split(':');parts[3]=Buffer.alloc(16).toString('base64');assert.throws(()=>decrypt(parts.join(':')));
});
test('M-Pesa credentials are encrypted and bound to their business',()=>{
  const secret='business-only-mpesa-secret',encrypted=encryptMpesa(secret,17);
  assert.ok(encrypted.startsWith('enc:v2:'));
  assert.ok(!encrypted.includes(secret));
  assert.equal(decryptMpesa(encrypted,17),secret);
  assert.throws(()=>decryptMpesa(encrypted,18));
});
test('Production M-Pesa encryption requires a stable deployment key',()=>{
  const previousEnvironment=process.env.NODE_ENV,previousKey=process.env.MPESA_ENCRYPTION_KEY;
  process.env.NODE_ENV='production';delete process.env.MPESA_ENCRYPTION_KEY;
  try{assert.throws(()=>encryptMpesa('credential',17),/MPESA_ENCRYPTION_KEY must be configured/);}
  finally{if(previousEnvironment===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=previousEnvironment;if(previousKey===undefined)delete process.env.MPESA_ENCRYPTION_KEY;else process.env.MPESA_ENCRYPTION_KEY=previousKey;}
});
test('M-Pesa cannot fall back to former shared environment credentials',()=>{
  const provider=require('../src/services/mpesa');
  process.env.MPESA_CONSUMER_KEY='old-shared-key';
  process.env.MPESA_CONSUMER_SECRET='old-shared-secret';
  assert.throws(()=>provider.credentialsFromRow(null,17),error=>error.status===503);
  delete process.env.MPESA_CONSUMER_KEY;
  delete process.env.MPESA_CONSUMER_SECRET;
});
test('M-Pesa callback URLs must use HTTPS in production',()=>{
  const provider=require('../src/services/mpesa');
  const previousEnvironment=process.env.NODE_ENV,previousCallback=process.env.MPESA_CALLBACK_URL;
  process.env.NODE_ENV='production';process.env.MPESA_CALLBACK_URL='http://payments.example.test/api/mpesa/callback';
  try{
    assert.throws(()=>provider.getCallbackUrl(),/must use HTTPS/);
    process.env.MPESA_CALLBACK_URL='https://payments.example.test/api/mpesa/callback';
    assert.equal(provider.getCallbackUrl(),'https://payments.example.test/api/mpesa/callback');
  }finally{if(previousEnvironment===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=previousEnvironment;if(previousCallback===undefined)delete process.env.MPESA_CALLBACK_URL;else process.env.MPESA_CALLBACK_URL=previousCallback;}
});
test('M-Pesa configuration responses reveal status only, never encrypted credentials',()=>{
  const {publicConfig}=require('../src/controllers/mpesaConfigController');
  const response=publicConfig({
    consumer_key_encrypted:'encrypted-key',consumer_secret_encrypted:'encrypted-secret',
    shortcode_encrypted:'encrypted-shortcode',passkey_encrypted:'encrypted-passkey',
    environment:'sandbox',enabled:1,
  });
  assert.equal(response.enabled,true);
  assert.equal(response.consumerKeyConfigured,true);
  assert.equal(JSON.stringify(response).includes('encrypted-'),false);
});
test('M-Pesa normalizes Kenyan mobile numbers and rejects invalid values',()=>{
  const {normalizeKenyanPhone}=require('../src/services/mpesa');
  assert.equal(normalizeKenyanPhone('0712 345 678'),'254712345678');
  assert.equal(normalizeKenyanPhone('+254 112-345-678'),'254112345678');
  assert.equal(normalizeKenyanPhone('254712345678'),'254712345678');
  assert.equal(normalizeKenyanPhone('0712 345 67'),null);
  assert.equal(normalizeKenyanPhone('+255712345678'),null);
});
