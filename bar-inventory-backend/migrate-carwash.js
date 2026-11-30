const { query } = require('./src/config/db');

async function migrate() {
  try {
    console.log('Starting Car Wash Management System migration...');

    // 1. Vehicle Registry (extending fleet_vehicles or creating a dedicated one)
    // The issue asks for a permanent vehicle registry with specific fields.
    // fleet_vehicles already has: registration_no, make, model, model_year, vehicle_type, fuel_type, vin, current_odometer, status, location_id, notes.
    // We need to add: vehicle_category, color, customer_id, total_visits, last_visit, total_spent, customer_preferences, outstanding_balances.
    // photographs will be handled via a separate table or a JSON column.
    
    console.log('Migrating fleet_vehicles for Car Wash Module...');
    
    // Check existing columns first because MySQL doesn't support ALTER TABLE ADD COLUMN IF NOT EXISTS
    const { rows: columns } = await query('SHOW COLUMNS FROM fleet_vehicles');
    const existing = columns.map(c => c.Field);

    const addColumn = async (col, type, after) => {
      if (!existing.includes(col)) {
        await query(`ALTER TABLE fleet_vehicles ADD COLUMN ${col} ${type} AFTER ${after}`);
        console.log(`Added column ${col} to fleet_vehicles`);
      }
    };

    await addColumn('customer_id', 'INT', 'notes');
    await addColumn('category', 'VARCHAR(50)', 'customer_id');
    await addColumn('color', 'VARCHAR(30)', 'category');
    await addColumn('total_visits', 'INT DEFAULT 0', 'color');
    await addColumn('last_visit', 'DATETIME', 'total_visits');
    await addColumn('total_spent', 'DECIMAL(15,2) DEFAULT 0', 'last_visit');
    await addColumn('preferences', 'TEXT', 'total_spent');
    await addColumn('outstanding_balance', 'DECIMAL(15,2) DEFAULT 0', 'preferences');

    try {
      await query('ALTER TABLE fleet_vehicles ADD INDEX idx_fleet_vehicles_customer (customer_id)');
    } catch (e) { /* ignore if index exists */ }
    try {
      await query('ALTER TABLE fleet_vehicles ADD INDEX idx_fleet_vehicles_reg (registration_no)');
    } catch (e) { /* ignore if index exists */ }

    // 2. Service Catalogue
    await query(`
      CREATE TABLE IF NOT EXISTS car_wash_services (
        id INT AUTO_INCREMENT PRIMARY KEY,
        business_id INT NOT NULL,
        name VARCHAR(150) NOT NULL,
        description TEXT,
        base_price DECIMAL(12,2) NOT NULL DEFAULT 0,
        category VARCHAR(50), -- Link to vehicle category
        estimated_duration_minutes INT DEFAULT 30,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_cw_services_business (business_id)
      )
    `);
    console.log('Ensured car_wash_services table exists');

    // 3. Service Orders
    await query(`
      CREATE TABLE IF NOT EXISTS car_wash_orders (
        id INT AUTO_INCREMENT PRIMARY KEY,
        business_id INT NOT NULL,
        location_id INT,
        vehicle_id INT NOT NULL,
        customer_id INT, -- Can be null for walk-ins
        service_id INT, -- Main service
        status VARCHAR(30) NOT NULL DEFAULT 'arrived', 
        -- arrived, awaiting_payment, waiting, washing, detailing, quality_inspection, ready_for_collection, completed
        payment_status VARCHAR(20) DEFAULT 'pending', -- pending, paid, partial
        payment_method VARCHAR(20),
        total_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        arrival_time TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        start_time DATETIME,
        end_time DATETIME,
        assigned_staff_id INT,
        bay_number VARCHAR(10),
        notes TEXT,
        pricing_snapshot_json JSON, -- Store price at time of order
        created_by INT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_cw_orders_business (business_id),
        INDEX idx_cw_orders_status (status),
        INDEX idx_cw_orders_vehicle (vehicle_id)
      )
    `);
    console.log('Ensured car_wash_orders table exists');

    // 4. Staff Commissions
    await query(`
      CREATE TABLE IF NOT EXISTS car_wash_commissions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        business_id INT NOT NULL,
        order_id INT NOT NULL,
        staff_id INT NOT NULL,
        amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        commission_type VARCHAR(20), -- fixed, percentage
        earned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_cw_commissions_staff (staff_id),
        INDEX idx_cw_commissions_order (order_id)
      )
    `);
    console.log('Ensured car_wash_commissions table exists');

    // 5. Vehicle Inspections & Photos
    await query(`
      CREATE TABLE IF NOT EXISTS car_wash_inspections (
        id INT AUTO_INCREMENT PRIMARY KEY,
        order_id INT NOT NULL,
        inspection_type VARCHAR(20), -- before, after
        damage_notes TEXT,
        customer_instructions TEXT,
        customer_acknowledged BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_cw_inspections_order (order_id)
      )
    `);
    console.log('Ensured car_wash_inspections table exists');

    await query(`
      CREATE TABLE IF NOT EXISTS car_wash_photos (
        id INT AUTO_INCREMENT PRIMARY KEY,
        order_id INT NOT NULL,
        inspection_id INT,
        photo_url TEXT NOT NULL,
        photo_type VARCHAR(20), -- arrival, departure, damage
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_cw_photos_order (order_id)
      )
    `);
    console.log('Ensured car_wash_photos table exists');

    // 6. Inventory Consumption Recipes
    await query(`
      CREATE TABLE IF NOT EXISTS car_wash_service_items (
        id INT AUTO_INCREMENT PRIMARY KEY,
        service_id INT NOT NULL,
        item_id INT NOT NULL, -- Link to inventory_items
        quantity DECIMAL(12,4) NOT NULL,
        INDEX idx_cw_service_items_service (service_id)
      )
    `);
    console.log('Ensured car_wash_service_items table exists');

    console.log('Car Wash Management System migration completed successfully');
    process.exit(0);
  } catch (err) {
    console.error('Migration failed:', err);
    process.exit(1);
  }
}

migrate();
