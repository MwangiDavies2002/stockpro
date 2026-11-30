const { query, getClient } = require('../config/db');
const { getBusinessId } = require('../utils/tenant');
const JournalEngine = require('../models/JournalEngine');

const CarWash = {
  // Service Catalogue
  getServices: async (req, res, next) => {
    try {
      const { rows } = await query('SELECT * FROM car_wash_services WHERE business_id=? AND is_active=TRUE ORDER BY name', [getBusinessId(req)]);
      res.json(rows);
    } catch (e) { next(e); }
  },

  saveService: async (req, res, next) => {
    try {
      const bid = getBusinessId(req), b = req.body;
      const id = req.params.id ? Number(req.params.id) : null;
      const data = {
        name: b.name,
        description: b.description || null,
        base_price: Number(b.basePrice || 0),
        category: b.category || null,
        estimated_duration_minutes: Number(b.estimatedDuration || 30),
        is_active: b.isActive !== false
      };
      
      if (id) {
        const cols = Object.keys(data);
        await query(`UPDATE car_wash_services SET ${cols.map(k=>`${k}=?`).join(',')}, updated_at=NOW() WHERE id=? AND business_id=?`, [...cols.map(k=>data[k]), id, bid]);
        res.json({ id, ...data });
      } else {
        const values = { ...data, business_id: bid };
        const keys = Object.keys(values);
        const { insertId } = await query(`INSERT INTO car_wash_services (${keys.join(',')}) VALUES (${keys.map(()=>'?').join(',')})`, keys.map(k=>values[k]));
        res.status(201).json({ id: insertId, ...values });
      }
    } catch (e) { next(e); }
  },

  // Orders & Queue
  getQueue: async (req, res, next) => {
    try {
      const bid = getBusinessId(req);
      const { rows } = await query(`
        SELECT o.*, v.registration_no, v.make, v.model, v.color, s.name as service_name, c.name as customer_name
        FROM car_wash_orders o
        JOIN fleet_vehicles v ON v.id = o.vehicle_id
        LEFT JOIN car_wash_services s ON s.id = o.service_id
        LEFT JOIN customers c ON c.id = o.customer_id
        WHERE o.business_id = ? AND o.status != 'completed'
        ORDER BY o.arrival_time ASC
      `, [bid]);
      res.json(rows);
    } catch (e) { next(e); }
  },

  checkIn: async (req, res, next) => {
    const client = await getClient();
    try {
      const bid = getBusinessId(req), b = req.body;
      await client.query('BEGIN');

      const vehicleId = Number(b.vehicleId);
      const serviceId = Number(b.serviceId);
      const customerId = b.customerId ? Number(b.customerId) : null;
      
      const { rows: serviceRows } = await client.query('SELECT * FROM car_wash_services WHERE id=? AND business_id=?', [serviceId, bid]);
      if (!serviceRows.length) throw new Error('Service not found');
      const service = serviceRows[0];

      const orderData = {
        business_id: bid,
        location_id: b.locationId ? Number(b.locationId) : null,
        vehicle_id: vehicleId,
        customer_id: customerId,
        service_id: serviceId,
        total_amount: service.base_price,
        pricing_snapshot_json: JSON.stringify(service),
        status: 'arrived',
        created_by: req.user.id
      };

      const keys = Object.keys(orderData);
      const { insertId } = await client.query(`INSERT INTO car_wash_orders (${keys.join(',')}) VALUES (${keys.map(()=>'?').join(',')})`, keys.map(k=>orderData[k]));
      
      await client.query('UPDATE fleet_vehicles SET last_visit=NOW(), total_visits=total_visits+1 WHERE id=? AND business_id=?', [vehicleId, bid]);

      await client.query('COMMIT');
      res.status(201).json({ id: insertId, ...orderData });
    } catch (e) {
      await client.query('ROLLBACK');
      next(e);
    } finally { client.release(); }
  },

  updateStatus: async (req, res, next) => {
    try {
      const bid = getBusinessId(req), id = Number(req.params.id), { status, staffId, bayNumber } = req.body;
      const validStatuses = ['arrived', 'awaiting_payment', 'waiting', 'washing', 'detailing', 'quality_inspection', 'ready_for_collection', 'completed'];
      
      const updateFields = {};
      if (status) {
        if (!validStatuses.includes(status)) throw new Error('Invalid status');
        updateFields.status = status;
        if (status === 'washing' && !req.body.startTime) updateFields.start_time = new Date();
        if (status === 'completed') updateFields.end_time = new Date();
      }
      if (staffId !== undefined) updateFields.assigned_staff_id = staffId ? Number(staffId) : null;
      if (bayNumber !== undefined) updateFields.bay_number = bayNumber || null;

      if (Object.keys(updateFields).length === 0) return res.json({ success: true });

      const cols = Object.keys(updateFields);
      await query(`UPDATE car_wash_orders SET ${cols.map(k=>`${k}=?`).join(',')}, updated_at=NOW() WHERE id=? AND business_id=?`, [...cols.map(k=>updateFields[k]), id, bid]);
      
      res.json({ success: true, ...updateFields });
    } catch (e) { next(e); }
  },
  
  saveInspection: async (req, res, next) => {
    try {
      const bid = getBusinessId(req), orderId = Number(req.params.id), b = req.body;
      const { rows: orderRows } = await query('SELECT id FROM car_wash_orders WHERE id=? AND business_id=?', [orderId, bid]);
      if (!orderRows.length) throw new Error('Order not found');
      
      const data = {
        order_id: orderId,
        inspection_type: b.type || 'before',
        damage_notes: b.damageNotes || null,
        customer_instructions: b.customerInstructions || null,
        customer_acknowledged: b.acknowledged === true
      };
      
      const keys = Object.keys(data);
      const { insertId } = await query(`INSERT INTO car_wash_inspections (${keys.join(',')}) VALUES (${keys.map(()=>'?').join(',')})`, keys.map(k=>data[k]));
      
      if (b.photos && Array.isArray(b.photos)) {
        for (const photoUrl of b.photos) {
          await query('INSERT INTO car_wash_photos (order_id, inspection_id, photo_url, photo_type) VALUES (?, ?, ?, ?)', 
            [orderId, insertId, photoUrl, b.type === 'after' ? 'departure' : 'arrival']);
        }
      }
      res.status(201).json({ id: insertId, ...data });
    } catch (e) { next(e); }
  },
  
  getInspection: async (req, res, next) => {
    try {
      const bid = getBusinessId(req), orderId = Number(req.params.id);
      const { rows: inspections } = await query('SELECT * FROM car_wash_inspections WHERE order_id=?', [orderId]);
      const { rows: photos } = await query('SELECT * FROM car_wash_photos WHERE order_id=?', [orderId]);
      res.json({ inspections, photos });
    } catch (e) { next(e); }
  },

  getStaffPerformance: async (req, res, next) => {
    try {
      const bid = getBusinessId(req);
      const { rows } = await query(`
        SELECT u.id, u.name, COUNT(o.id) as jobs_completed, COALESCE(SUM(c.amount),0) as total_commissions
        FROM users u
        LEFT JOIN car_wash_orders o ON o.assigned_staff_id = u.id AND o.business_id = u.business_id AND o.status = 'completed'
        LEFT JOIN car_wash_commissions c ON c.staff_id = u.id AND c.business_id = u.business_id
        WHERE u.business_id = ?
        GROUP BY u.id, u.name
      `, [bid]);
      res.json(rows);
    } catch (e) { next(e); }
  },

  processPayment: async (req, res, next) => {
    const client = await getClient();
    try {
      const bid = getBusinessId(req), id = Number(req.params.id), b = req.body;
      await client.query('BEGIN');
      const { rows: orderRows } = await client.query('SELECT * FROM car_wash_orders WHERE id=? AND business_id=?', [id, bid]);
      if (!orderRows.length) throw new Error('Order not found');
      const order = orderRows[0];
      const amount = order.total_amount;
      const method = b.paymentMethod || 'cash';
      
      await client.query('UPDATE car_wash_orders SET payment_status=\'paid\', payment_method=?, updated_at=NOW() WHERE id=? AND business_id=?', [method, id, bid]);
      await client.query('UPDATE fleet_vehicles SET total_spent = total_spent + ? WHERE id=? AND business_id=?', [amount, order.vehicle_id, bid]);

      if (order.assigned_staff_id) {
        const commissionAmount = amount * 0.1;
        await client.query(`INSERT INTO car_wash_commissions (business_id, order_id, staff_id, amount, commission_type) VALUES (?, ?, ?, ?, ?)`, 
          [bid, id, order.assigned_staff_id, commissionAmount, 'percentage']);
      }

      const { rows: recipes } = await client.query('SELECT * FROM car_wash_service_items WHERE service_id=?', [order.service_id]);
      for (const recipe of recipes) {
        await client.query('UPDATE inventory_items SET stock = stock - ?, sold = sold + ? WHERE id=? AND business_id=?', [recipe.quantity, recipe.quantity, recipe.item_id, bid]);
      }

      const typeMap = { cash: 'CASH_SALE', mpesa: 'MPESA_SALE', bank: 'BANK_SALE', credit: 'CREDIT_SALE' };
      const transactionType = typeMap[method] || 'CASH_SALE';
      if (method === 'credit') {
        if (!order.customer_id) throw new Error('Customer required for credit payment');
        await client.query('UPDATE customers SET balance = balance + ? WHERE id=? AND business_id=?', [amount, order.customer_id, bid]);
      }
      await JournalEngine.generate(transactionType, amount, `CARWASH-ORD-${id}`, `Car wash service for vehicle #${order.vehicle_id}`, client);

      await client.query('COMMIT');
      res.json({ success: true });
    } catch (e) { await client.query('ROLLBACK'); next(e); } finally { client.release(); }
  },

  getManagementDashboard: async (req, res, next) => {
    try {
      const bid = getBusinessId(req);
      const results = await Promise.all([
        query("SELECT SUM(total_amount) as today_revenue, COUNT(*) as today_washes FROM car_wash_orders WHERE business_id=? AND DATE(created_at) = CURRENT_DATE AND payment_status='paid'", [bid]),
        query("SELECT COUNT(*) as active_vehicles FROM car_wash_orders WHERE business_id=? AND status NOT IN ('completed', 'cancelled')", [bid]),
        query("SELECT AVG(TIMESTAMPDIFF(MINUTE, arrival_time, end_time)) as avg_service_time FROM car_wash_orders WHERE business_id=? AND status='completed' AND end_time IS NOT NULL", [bid]),
        query("SELECT name, COUNT(*) as wash_count FROM car_wash_orders o JOIN car_wash_services s ON s.id=o.service_id WHERE o.business_id=? GROUP BY s.id, s.name ORDER BY wash_count DESC LIMIT 5", [bid])
      ]);
      res.json({
        revenue: results[0].rows[0].today_revenue || 0,
        washes: results[0].rows[0].today_washes || 0,
        active: results[1].rows[0].active_vehicles || 0,
        avgTime: results[2].rows[0].avg_service_time || 0,
        topServices: results[3].rows
      });
    } catch (e) { next(e); }
  }
};

module.exports = CarWash;
