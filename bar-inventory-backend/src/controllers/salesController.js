const { getClient } = require('../config/db');
const { sendLowStockAlert } = require('../utils/notifications');
const JournalEngine = require('../models/JournalEngine');
const Setting = require('../models/Setting');
const { getBusinessId } = require('../utils/tenant');

/* POST /api/sales */
/**
 * Record a multi-item sale atomically: validates stock for every line
 * item first, then in a single transaction inserts the sale, inserts
 * each sale_item, deducts stock, and logs each inventory movement.
 * If any line fails, the whole transaction rolls back — no partial sales.
 *
 * Expected body: { items: [{ itemId, quantity, unitPrice }], paymentMethod, note }
 */
async function create(req, res, next) {
  let { items = [] } = req.body;
  const { paymentMethod, note, locationId, customerId } = req.body;

  if (!Array.isArray(items) || !items.length) {
    return res.status(400).json({ message: 'Sale must include at least one item' });
  }
  const combined = new Map();
  for (const line of items) {
    const previous = combined.get(Number(line.itemId));
    if (previous && previous.unitPrice !== line.unitPrice) return res.status(400).json({message:'Duplicate product lines must use the same price'});
    const serialIds = [...(Array.isArray(line.serialIds) ? line.serialIds : []), ...(previous?.serialIds || [])].map(Number);
    combined.set(Number(line.itemId), {...line,quantity: Number(line.quantity)+(previous?.quantity||0),serialIds});
  }
  items = [...combined.values()].sort((a,b)=>Number(a.itemId)-Number(b.itemId));
  for (const line of items) {
    if (!line.itemId || !Number.isInteger(line.quantity) || line.quantity < 1) {
      return res.status(400).json({ message: 'Each item needs a valid itemId and quantity >= 1' });
    }
    if (line.unitPrice !== undefined && (typeof line.unitPrice !== 'number' || line.unitPrice <= 0)) {
      return res.status(400).json({ message: `Invalid price for item ${line.itemId}: price must be greater than 0` });
    }
  }

  const client = await getClient();
  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM users WHERE id=? AND business_id=? FOR UPDATE',[req.user.id,getBusinessId(req)]);
    // Pre-check all stock levels before touching anything
    const stockChecks = [];
    for (const line of items) {
      const { rows } = await client.query(
        'SELECT id, name, stock, threshold, price, cost, location_id, not_for_selling, track_serial_numbers FROM inventory_items WHERE id=? AND business_id=? FOR UPDATE',
        [line.itemId, getBusinessId(req)]
      );
      if (!rows.length) {
        await client.query('ROLLBACK');
        return res.status(404).json({ message: `Item ${line.itemId} not found` });
      }
      const item = rows[0];
      if (item.not_for_selling) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: `${item.name} is marked not for selling` });
      }
      if (item.stock < line.quantity) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          message: `Insufficient stock for ${item.name}: have ${item.stock}, need ${line.quantity}`,
        });
      }
      stockChecks.push({ item, line });
    }

    // Serialized products: the cashier must pick exactly one serial per unit sold
    const serialSelections = new Map();
    for (const { item, line } of stockChecks) {
      if (!item.track_serial_numbers) continue;
      const ids = [...new Set((line.serialIds || []).map(Number))].filter(id => Number.isInteger(id) && id > 0);
      if (ids.length !== line.quantity) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: `Select ${line.quantity} serial number(s) for ${item.name}` });
      }
      const { rows: serials } = await client.query(
        `SELECT id, serial_number FROM item_serials WHERE business_id=? AND item_id=? AND status='in_stock' AND id IN (${ids.map(() => '?').join(',')}) FOR UPDATE`,
        [getBusinessId(req), item.id, ...ids]
      );
      if (serials.length !== ids.length) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: `One or more selected serial numbers for ${item.name} are no longer in stock` });
      }
      serialSelections.set(item.id, serials);
    }

    const saleLocation=Number(locationId||stockChecks[0].item.location_id);
    if(stockChecks.some(({item})=>Number(item.location_id)!==saleLocation))throw Object.assign(new Error('All sale products must belong to the selected location'),{status:400});
    const total = stockChecks.reduce(
      (sum, { item, line }) => {
        const unitPrice = line.unitPrice ?? item.price;
        const discountPercent = Number(line.discountPercent || 0);
        const gross = unitPrice * line.quantity;
        const discount = gross * (discountPercent / 100);
        return sum + (gross - discount);
      },
      0
    );

    // Calculate COGS total
    let totalCogs = 0;
    for (const { item, line } of stockChecks) {
      // Need cost from item. We should fetch cost in the stock check query.
      totalCogs += (item.cost || 0) * line.quantity;
    }

    // Credit sales: require a customer and check they have room on their tab
    if (paymentMethod === 'credit') {
      if (!customerId) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: 'A customer is required for credit sales' });
      }
      const custRes = await client.query('SELECT balance, credit_limit, active FROM customers WHERE id=? AND business_id=?', [customerId, getBusinessId(req)]);
      if (!custRes.rows.length) {
        await client.query('ROLLBACK');
        return res.status(404).json({ message: 'Customer not found' });
      }
      const customer = custRes.rows[0];
      if (!customer.active) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: 'This customer account is inactive' });
      }
      if (!req.body.overrideCreditLimit && Number(customer.balance) + total > Number(customer.credit_limit)) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          message: `Credit limit exceeded: balance KSh ${customer.balance} + this sale KSh ${total} exceeds limit KSh ${customer.credit_limit}`,
        });
      }
    }



    const saleNote = note || (paymentMethod ? `Sale via ${paymentMethod}` : 'Sale recorded');
    const { insertId: saleId } = await client.query(
      'INSERT INTO sales (business_id,total,created_by,notes,payment_method,location_id,customer_id) VALUES (?,?,?,?,?,?,?)',
      [getBusinessId(req), total, req.user?.id || null, saleNote, paymentMethod || 'cash', saleLocation, customerId || null]
    );

    const updatedItems = [];
    for (const { item, line } of stockChecks) {
      const unitPrice = line.unitPrice ?? item.price;
      const discountPercent = Number(line.discountPercent || 0);
      const gross = unitPrice * line.quantity;
      const netRevenue = Number((gross - (gross * (discountPercent / 100))).toFixed(2));

      await client.query(
        'INSERT INTO sale_items (sale_id, item_id, item_name, quantity, unit_price, unit_cost, net_revenue, discount_percent, serials_json) VALUES (?,?,?,?,?,?,?,?,?)',
        [saleId, item.id, item.name, line.quantity, unitPrice, item.cost, netRevenue, discountPercent, JSON.stringify((serialSelections.get(item.id) || []).map(s => s.serial_number))]
      );

      const soldSerialIds = serialSelections.get(item.id);
      if (soldSerialIds?.length) {
        await client.query(
          `UPDATE item_serials SET status='sold', sale_id=? WHERE id IN (${soldSerialIds.map(() => '?').join(',')})`,
          [saleId, ...soldSerialIds.map(s => s.id)]
        );
      }

      await client.query(
        'UPDATE inventory_items SET stock=stock-?,sold=sold+?,updated_at=NOW() WHERE id=?',
        [line.quantity, line.quantity, item.id]
      );

      const { rows: [updated] } = await client.query(
        'SELECT * FROM inventory_items WHERE id=? AND business_id=?',
        [item.id, getBusinessId(req)]
      );

      await client.query(
        'INSERT INTO inventory_stock_log (item_id, change_type, qty_change, before_stock, after_stock, user_id, note) VALUES (?,?,?,?,?,?,?)',
        [item.id, 'sale', line.quantity, item.stock, updated.stock, req.user?.id || null, saleNote]
      );

      updatedItems.push(updated);
    }

    await require('../utils/accountingDefaults').ensureSalesAccountingMappings(client);
    if (paymentMethod === 'credit') {
      await client.query('UPDATE customers SET balance = balance + ? WHERE id=? AND business_id=?', [total, customerId, getBusinessId(req)]);
      // 2. Journal Entry for Credit Sale
      await JournalEngine.generate('CREDIT_SALE', total, `Sale #${saleId}`, saleNote, client, { cogsAmount: totalCogs });
    } else {
      // CASH/MOBILE/BANK SALE INTEGRATION
      let type = 'CASH_SALE';
      if (paymentMethod === 'mpesa') type = 'MPESA_SALE';
      if (paymentMethod === 'bank') type = 'BANK_SALE';

      await JournalEngine.generate(type, total, `Sale #${saleId}`, saleNote, client, { cogsAmount: totalCogs });
    }

    const { rows: [sale] } = await client.query('SELECT * FROM sales WHERE id=? AND business_id=?', [saleId, getBusinessId(req)]);
    const { rows: saleItems } = await client.query('SELECT * FROM sale_items WHERE sale_id=?', [saleId]);

    await client.query('COMMIT');

    // Fire low-stock alerts after commit, outside the transaction
    for (const updated of updatedItems) {
      if (updated.stock <= updated.threshold) {
        sendLowStockAlert(updated).catch(() => {});
      }
    }

    res.status(201).json({ sale, items: saleItems, updatedStock: updatedItems });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

/* GET /api/sales */
/**
 * List sales with their line items, most recent first.
 */
async function getAll(req, res, next) {
  const client = await getClient();
  try {
    const { rows: sales } = await client.query(
      `SELECT s.*, u.name AS created_by_name,c.name AS customer_name
       FROM sales s
       LEFT JOIN users u ON u.id = s.created_by AND u.business_id=s.business_id
       LEFT JOIN customers c ON c.id=s.customer_id AND c.business_id=s.business_id
       WHERE s.business_id=?
       ORDER BY s.created_at DESC
       LIMIT 200`,
      [getBusinessId(req)]
    );
    const ids = sales.map((s) => s.id);
    let items = [];
    if (ids.length) {
      const placeholders = ids.map(() => '?').join(',');
      const { rows } = await client.query(
        `SELECT * FROM sale_items WHERE sale_id IN (${placeholders})`,
        ids
      );
      items = rows;
    }
    const result = sales.map((s) => ({
      ...s,
      items: items.filter((i) => i.sale_id === s.id),
    }));
    res.json(result);
  } catch (err) { next(err); }
  finally { client.release(); }
}

/* GET /api/sales/:id */
/**
 * Get one sale with its line items.
 */
async function getOne(req, res, next) {
  const client = await getClient();
  try {
    const { rows } = await client.query('SELECT * FROM sales WHERE id=? AND business_id=?', [req.params.id, getBusinessId(req)]);
    if (!rows.length) return res.status(404).json({ message: 'Sale not found' });
    const { rows: items } = await client.query('SELECT * FROM sale_items WHERE sale_id=?', [req.params.id]);
    res.json({ ...rows[0], items });
  } catch (err) { next(err); }
  finally { client.release(); }
}

module.exports = { create, getAll, getOne };
