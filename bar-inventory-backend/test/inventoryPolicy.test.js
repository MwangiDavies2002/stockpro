const assert = require('node:assert/strict');
const test = require('node:test');
const { normalize } = require('../src/utils/inventoryPolicy');

test('normalizes SKUs to uppercase and accepts up to eight alphanumeric characters', () => {
  assert.equal(normalize({ name: 'Bottle', sku: 'ab12cd34', locationId: 1 }).sku, 'AB12CD34');
  assert.throws(() => normalize({ name: 'Bottle', sku: 'abc123456', locationId: 1 }), /up to 8/);
  assert.throws(() => normalize({ name: 'Bottle', sku: 'ABC-123', locationId: 1 }), /up to 8 letters or numbers/);
});

test('generates an eight-character alphanumeric SKU when blank', () => {
  assert.match(normalize({ name: 'Bottle', locationId: 1 }).sku, /^[A-Z0-9]{8}$/);
});

test('preserves an unchanged legacy SKU but validates replacement SKUs', () => {
  const existing = {
    id: 1,
    name: 'Legacy product',
    category: '',
    unit: 'Pieces',
    stock: 1,
    threshold: 0,
    cost: 10,
    price: 20,
    location_id: 1,
    sku: 'LEGACY-SKU',
  };
  assert.equal(normalize({ name: 'Updated legacy product', locationId: 1 }, existing).sku, 'LEGACY-SKU');
  assert.throws(() => normalize({ name: 'Updated legacy product', sku: 'NEW-LONG-SKU', locationId: 1 }, existing), /up to 8/);
});
