async function migrate(connection) {
  const q = (sql, params=[]) => connection.query(sql,params);
  const add = async (table,column,type) => { const [rows]=await q(`SHOW COLUMNS FROM ${table} LIKE ?`,[column]); if (!rows.length) await q(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`); };
  await q('CREATE TABLE IF NOT EXISTS schema_migrations (version VARCHAR(100) PRIMARY KEY,applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)');
  const step = async (version, fn) => { const [rows]=await q('SELECT version FROM schema_migrations WHERE version=?',[version]); if (!rows.length) { await fn(); await q('INSERT INTO schema_migrations(version) VALUES (?)',[version]); } };
  await step('001-shop-financial-scope', async () => {
    for (const table of ['accounting_settings','journal_entries','shifts']) await add(table,'business_id','INT NOT NULL DEFAULT 1');
    await q('UPDATE journal_entries j JOIN users u ON u.id=j.created_by SET j.business_id=u.business_id');
    await q('UPDATE shifts s JOIN users u ON u.id=s.user_id SET s.business_id=u.business_id');
    await q('UPDATE accounting_settings s LEFT JOIN chart_of_accounts a ON a.id=s.account_id LEFT JOIN treasury t ON t.id=s.treasury_id SET s.business_id=COALESCE(a.business_id,t.business_id,s.business_id)');
    const [primary]=await q("SHOW INDEX FROM accounting_settings WHERE Key_name='PRIMARY'");
    if (!primary.some(row=>row.Column_name==='business_id')) await q('ALTER TABLE accounting_settings DROP PRIMARY KEY, ADD PRIMARY KEY(business_id,setting_key)');
    for (const [table,column,index] of [['chart_of_accounts','account_code','shop_account_code'],['journal_entries','reference','shop_journal_reference']]) {
      const [indices]=await q(`SHOW INDEX FROM ${table}`);
      const single=indices.filter(row=>!row.Non_unique && row.Column_name===column && row.Key_name!=='PRIMARY' && indices.filter(other=>other.Key_name===row.Key_name).length===1);
      for (const row of single) await q(`ALTER TABLE ${table} DROP INDEX \`${row.Key_name}\``);
      if (!indices.some(row=>row.Key_name===index)) await q(`ALTER TABLE ${table} ADD UNIQUE KEY ${index}(business_id,${column})`);
    }
  });
  await step('002-import-and-retries', async () => {
    await q("ALTER TABLE inventory_items MODIFY category VARCHAR(512) NOT NULL DEFAULT ''");
    await q('CREATE TABLE IF NOT EXISTS operation_requests (business_id INT NOT NULL,operation VARCHAR(40) NOT NULL,request_key VARCHAR(100) NOT NULL,result_json JSON NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(business_id,operation,request_key))');
  });
  await step('003-provider-tables', async () => {
    await q('CREATE TABLE IF NOT EXISTS owner_network_members (business_id INT PRIMARY KEY,region VARCHAR(80) NOT NULL,segment VARCHAR(80) NOT NULL,opted_in BOOLEAN NOT NULL DEFAULT FALSE,verified BOOLEAN NOT NULL DEFAULT FALSE,joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)');
    await q('CREATE TABLE IF NOT EXISTS owner_network_invites (code_hash CHAR(64) PRIMARY KEY,business_id INT NOT NULL,expires_at DATETIME NOT NULL,used_by INT NULL,INDEX(business_id))');
    await q("CREATE TABLE IF NOT EXISTS mpesa_payments (id INT AUTO_INCREMENT PRIMARY KEY,business_id INT NOT NULL,transaction_id VARCHAR(100) NOT NULL UNIQUE,phone VARCHAR(30),amount DECIMAL(15,2) NOT NULL,price_group VARCHAR(30),mpesa_receipt VARCHAR(100) UNIQUE,status VARCHAR(30) NOT NULL DEFAULT 'pending',item_id INT NULL,item_name VARCHAR(150),purpose VARCHAR(30) DEFAULT 'sale',reference_id INT NULL,result_code INT NULL,verified_at DATETIME NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)");
    await q("CREATE TABLE IF NOT EXISTS notifications (id INT AUTO_INCREMENT PRIMARY KEY,business_id INT NOT NULL,type VARCHAR(40) NOT NULL,title VARCHAR(200) NOT NULL,message TEXT NOT NULL,read_at DATETIME NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)");
    await q("CREATE TABLE IF NOT EXISTS integration_jobs (id INT AUTO_INCREMENT PRIMARY KEY,business_id INT NOT NULL,provider VARCHAR(30) NOT NULL,reference_id INT NULL,payload JSON NOT NULL,status VARCHAR(30) DEFAULT 'pending',attempts INT DEFAULT 0,response_json JSON NULL,last_error TEXT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP)");
  });
  await step('004-historical-costs', async () => {
    await add('sale_items','unit_cost','DECIMAL(15,4) NULL'); await add('sale_items','net_revenue','DECIMAL(15,2) NULL'); await add('sales_document_items','unit_cost','DECIMAL(15,4) NULL');
  });
  await step('005-provider-state',async()=>{
    await add('mpesa_payments','payload_json','JSON NULL');await add('mpesa_payments','created_by','INT NULL');
    await add('businesses','etims_branch_id',"VARCHAR(2) NOT NULL DEFAULT '00'");
    await add('businesses','etims_last_invoice_no','BIGINT NOT NULL DEFAULT 0');
    await add('businesses','etims_initialized','BOOLEAN NOT NULL DEFAULT FALSE');
    await add('sales_documents','etims_invoice_number','BIGINT NULL');await add('sales_documents','etims_receipt_json','JSON NULL');
    for(const[column,type]of [['etims_item_code','VARCHAR(60) NULL'],['etims_class_code','VARCHAR(20) NULL'],['etims_tax_category','VARCHAR(5) NULL'],['etims_qty_unit','VARCHAR(5) NULL'],['etims_pkg_unit','VARCHAR(5) NULL']])await add('inventory_items',column,type);
  });
  await step('006-shift-sale-boundary',async()=>{
    await add('shifts','sales_start_id','BIGINT NULL');
  });
  await step('007-packages-roles-locations',()=>require('./accessMigration').migrateAccess(connection));

  await step('008-platform-superadmin',()=>require('./platformMigration').migratePlatform(connection));

  await step('009-themes-business-creation',()=>require('./platformMigration').migratePlatform(connection));
  await step('010-accounting-detail-length',()=>require('./accountingDetailMigration').migrateAccountingDetails(connection));
  await step('011-opening-journal-policy',()=>require('./journalMigration').migrateJournals(connection));
  await step('012-treasury-details',()=>require('./treasuryMigration').migrateTreasury(connection));
  await step('013-sales-document-workflow',()=>require('./salesWorkflowMigration').migrateSalesWorkflow(connection));
  await step('014-purchase-payables',()=>require('./purchaseWorkflowMigration').migratePurchases(connection));
  await step('015-inventory-catalog-integrity',()=>require('./inventoryMigration').migrateInventory(connection));
  await step('016-stock-transfers-expenses',()=>require('./operationsMigration').migrateOperations(connection));
  await step('017-discount-customer-restrictions',async()=>{
    await add('discounts','customer_restriction_id','INT NULL');
    await add('users','google_sub','VARCHAR(255) NULL');
  });
  await step('018-product-identifiers-and-sellability',async()=>{
    await add('inventory_items','barcode_type',"VARCHAR(20) NOT NULL DEFAULT 'code128'");
    await add('inventory_items','track_serial_numbers','BOOLEAN NOT NULL DEFAULT FALSE');
    await add('inventory_items','serial_number','VARCHAR(150) NULL');
    await add('inventory_items','chassis_number','VARCHAR(100) NULL');
    await add('inventory_items','color','VARCHAR(80) NULL');
    await add('inventory_items','lot_number','VARCHAR(100) NULL');
    await add('inventory_items','not_for_selling','BOOLEAN NOT NULL DEFAULT FALSE');
  });
  await step('019-customer-contact-details',async()=>{
    for(const[column,type]of [['contact_type',"VARCHAR(20) NOT NULL DEFAULT 'customer'"],['entity_type',"VARCHAR(20) NOT NULL DEFAULT 'individual'"],['contact_id','VARCHAR(40) NULL'],['customer_group','VARCHAR(100) NULL'],['currency_code',"VARCHAR(3) NOT NULL DEFAULT 'KES'"],['alternate_phone','VARCHAR(20) NULL'],['landline','VARCHAR(20) NULL'],['email','VARCHAR(150) NULL'],['assigned_to','VARCHAR(120) NULL'],['account_type','VARCHAR(30) NULL'],['tax_number','VARCHAR(50) NULL'],['address_line1','VARCHAR(200) NULL'],['address_line2','VARCHAR(200) NULL'],['city','VARCHAR(100) NULL'],['state','VARCHAR(100) NULL'],['country','VARCHAR(100) NULL'],['zip_code','VARCHAR(20) NULL']])await add('customers',column,type);
    const[indices]=await q('SHOW INDEX FROM customers');if(!indices.some(row=>row.Key_name==='uq_customer_business_contact'))await q('ALTER TABLE customers ADD UNIQUE KEY uq_customer_business_contact(business_id,contact_id)');
  });
  await step('020-customer-opening-and-address-details',async()=>{
    for(const[column,type]of [['opening_balance','DECIMAL(15,2) NOT NULL DEFAULT 0'],['payment_term_value','INT NULL'],['payment_term_unit','VARCHAR(20) NULL'],['landmark','VARCHAR(150) NULL'],['street_name','VARCHAR(150) NULL'],['building_number','VARCHAR(50) NULL'],['additional_number','VARCHAR(50) NULL'],['id_number','VARCHAR(80) NULL'],...Array.from({length:10},(_,i)=>[`custom_field_${i+1}`,'VARCHAR(200) NULL'])])await add('customers',column,type);
  });
  await step('021-built-in-cashier-role',async()=>{
    const access=require('../utils/accessPolicy');
    await add('access_roles','is_builtin','BOOLEAN NOT NULL DEFAULT FALSE');
    const permissions=JSON.stringify(access.permissionDefaults(false));
    const [businesses]=await q('SELECT id FROM businesses');
    for(const business of businesses){
      await q('INSERT IGNORE INTO access_roles (business_id,name,permissions_json,is_builtin) VALUES (?,?,?,TRUE)',[business.id,'Cashier',permissions]);
      await q('UPDATE access_roles SET is_builtin=TRUE WHERE business_id=? AND name=?',[business.id,'Cashier']);
      await q("UPDATE users u JOIN access_roles r ON r.business_id=u.business_id AND r.name='Cashier' SET u.access_role_id=r.id WHERE u.business_id=? AND u.role='employee' AND u.access_role_id IS NULL",[business.id]);
    }
  });
  await step('022-customer-contact-schema-repair',async()=>{
    for(const[column,type]of [
      ['contact_type',"VARCHAR(20) NOT NULL DEFAULT 'customer'"],
      ['entity_type',"VARCHAR(20) NOT NULL DEFAULT 'individual'"],
      ['contact_id','VARCHAR(40) NULL'],
      ['customer_group','VARCHAR(100) NULL'],
      ['currency_code',"VARCHAR(3) NOT NULL DEFAULT 'KES'"],
      ['alternate_phone','VARCHAR(20) NULL'],
      ['landline','VARCHAR(20) NULL'],
      ['email','VARCHAR(150) NULL'],
      ['assigned_to','VARCHAR(120) NULL'],
      ['account_type','VARCHAR(30) NULL'],
      ['tax_number','VARCHAR(50) NULL'],
      ['address_line1','VARCHAR(200) NULL'],
      ['address_line2','VARCHAR(200) NULL'],
      ['city','VARCHAR(100) NULL'],
      ['state','VARCHAR(100) NULL'],
      ['country','VARCHAR(100) NULL'],
      ['zip_code','VARCHAR(20) NULL'],
      ['opening_balance','DECIMAL(15,2) NOT NULL DEFAULT 0'],
      ['payment_term_value','INT NULL'],
      ['payment_term_unit','VARCHAR(20) NULL'],
      ['landmark','VARCHAR(150) NULL'],
      ['street_name','VARCHAR(150) NULL'],
      ['building_number','VARCHAR(50) NULL'],
      ['additional_number','VARCHAR(50) NULL'],
      ['id_number','VARCHAR(80) NULL'],
      ...Array.from({length:10},(_,i)=>[`custom_field_${i+1}`,'VARCHAR(200) NULL'])
    ])await add('customers',column,type);
    const[indices]=await q('SHOW INDEX FROM customers');
    if(!indices.some(row=>row.Key_name==='uq_customer_business_contact'))await q('ALTER TABLE customers ADD UNIQUE KEY uq_customer_business_contact(business_id,contact_id)');
  });
  await step('023-supermarket-pro-package',async()=>{await require('./platformMigration').migratePlatform(connection);await q("UPDATE access_roles SET permissions_json=JSON_SET(permissions_json,'$.supermarket.view','all') WHERE is_builtin=TRUE AND name='Cashier'");});
  await step('024-configurable-shift-duration',async()=>{await add('shifts','duration_hours','INT NOT NULL DEFAULT 12');});
  await step('025-fleet-management',async()=>{await require('./platformMigration').migratePlatform(connection);await require('./fleetMigration').migrateFleet(connection);});
  await step('026-marketplace-listings',async()=>{
    await require('./platformMigration').migratePlatform(connection);
    await q("UPDATE platform_packages SET modules_json=JSON_ARRAY_APPEND(COALESCE(modules_json,JSON_ARRAY()),'$', 'marketplace') WHERE JSON_CONTAINS(COALESCE(modules_json,JSON_ARRAY()),JSON_QUOTE('marketplace'))=0");
    await q("CREATE TABLE IF NOT EXISTS marketplace_listings (id INT AUTO_INCREMENT PRIMARY KEY,business_id INT NOT NULL,inventory_item_id INT NOT NULL,description TEXT NULL,whatsapp_phone VARCHAR(40) NOT NULL,published BOOLEAN NOT NULL DEFAULT FALSE,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,UNIQUE KEY uq_marketplace_item(business_id,inventory_item_id),KEY idx_marketplace_published(published,updated_at),CONSTRAINT fk_marketplace_business FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,CONSTRAINT fk_marketplace_inventory FOREIGN KEY (inventory_item_id) REFERENCES inventory_items(id) ON DELETE CASCADE)");
    await q("UPDATE access_roles r JOIN users u ON u.access_role_id=r.id AND u.business_id=r.business_id SET r.permissions_json=JSON_SET(COALESCE(r.permissions_json,JSON_OBJECT()),'$.marketplace.view','all','$.marketplace.create',TRUE,'$.marketplace.update',TRUE) WHERE u.role='admin'");
  });
  await step('027-crm-workspace',async()=>{
    await q("CREATE TABLE IF NOT EXISTS crm_profiles (id INT AUTO_INCREMENT PRIMARY KEY,business_id INT NOT NULL,customer_id INT NOT NULL,stage VARCHAR(24) NOT NULL DEFAULT 'customer',source VARCHAR(120) NULL,estimated_value DECIMAL(15,2) NOT NULL DEFAULT 0,updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,UNIQUE KEY uq_crm_profile_customer(business_id,customer_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    await q("CREATE TABLE IF NOT EXISTS crm_activities (id INT AUTO_INCREMENT PRIMARY KEY,business_id INT NOT NULL,customer_id INT NOT NULL,kind VARCHAR(30) NOT NULL,title VARCHAR(180) NOT NULL,notes TEXT NULL,next_follow_up DATE NULL,created_by INT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,KEY idx_crm_activity_business(business_id,created_at),KEY idx_crm_activity_customer(business_id,customer_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    await q("CREATE TABLE IF NOT EXISTS crm_packages (id INT AUTO_INCREMENT PRIMARY KEY,business_id INT NOT NULL,name VARCHAR(120) NOT NULL,description TEXT NULL,price DECIMAL(15,2) NOT NULL DEFAULT 0,currency VARCHAR(3) NOT NULL DEFAULT 'KES',features_json JSON NOT NULL,active TINYINT(1) NOT NULL DEFAULT 1,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,UNIQUE KEY uq_crm_package_name(business_id,name)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    await q("CREATE TABLE IF NOT EXISTS crm_customer_packages (id INT AUTO_INCREMENT PRIMARY KEY,business_id INT NOT NULL,customer_id INT NOT NULL,package_id INT NOT NULL,price DECIMAL(15,2) NOT NULL,status VARCHAR(20) NOT NULL DEFAULT 'proposed',start_date DATE NULL,end_date DATE NULL,notes TEXT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,KEY idx_crm_assignment_business(business_id,customer_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  });
  await step('028-crm-leads-pipeline',async()=>{
    await q("CREATE TABLE IF NOT EXISTS crm_leads (id INT AUTO_INCREMENT PRIMARY KEY,business_id INT NOT NULL,name VARCHAR(150) NOT NULL,company VARCHAR(150) NULL,phone VARCHAR(30) NULL,email VARCHAR(150) NULL,reference VARCHAR(40) NULL,stage VARCHAR(24) NOT NULL DEFAULT 'inquiry',source VARCHAR(120) NULL,qualification_score TINYINT UNSIGNED NOT NULL DEFAULT 0,expected_revenue DECIMAL(15,2) NOT NULL DEFAULT 0,win_chance TINYINT UNSIGNED NOT NULL DEFAULT 10,quotation VARCHAR(150) NULL,paid_amount DECIMAL(15,2) NOT NULL DEFAULT 0,priority VARCHAR(12) NOT NULL DEFAULT 'normal',salesperson VARCHAR(120) NULL,next_follow_up DATETIME NULL,next_action VARCHAR(180) NULL,lost_reason VARCHAR(300) NULL,customer_id INT NULL,package_id INT NULL,package_price DECIMAL(15,2) NULL,created_by INT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,KEY idx_crm_leads_pipeline(business_id,stage,updated_at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    await q("CREATE TABLE IF NOT EXISTS crm_lead_activities (id INT AUTO_INCREMENT PRIMARY KEY,business_id INT NOT NULL,lead_id INT NOT NULL,kind VARCHAR(30) NOT NULL,direction VARCHAR(24) NULL,outcome VARCHAR(100) NULL,spoke_with VARCHAR(120) NULL,minutes SMALLINT UNSIGNED NULL,discussion TEXT NULL,next_follow_up DATETIME NULL,next_action VARCHAR(180) NULL,stage_after VARCHAR(24) NULL,created_by INT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,KEY idx_crm_lead_activity(business_id,lead_id,created_at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  });
  await step('029-crm-lead-capture-details',async()=>{
    for(const[column,type]of [['city','VARCHAR(100) NULL'],['industry','VARCHAR(100) NULL'],['source_detail','VARCHAR(180) NULL'],['interested_plans_json','JSON NULL'],['modules_of_interest_json','JSON NULL'],['needs','TEXT NULL'],['monthly_budget','DECIMAL(15,2) NULL'],['decision_maker','VARCHAR(20) NULL'],['buy_timing','VARCHAR(40) NULL'],['users_count','INT NULL'],['branches_count','INT NULL'],['expected_close_date','DATE NULL'],['quotation_amount','DECIMAL(15,2) NULL'],['quotation_sent_date','DATE NULL'],['payment_required_to_convert','DECIMAL(15,2) NULL']])await add('crm_leads',column,type);
    await q("UPDATE crm_leads SET interested_plans_json=JSON_ARRAY() WHERE interested_plans_json IS NULL");
    await q("UPDATE crm_leads SET modules_of_interest_json=JSON_ARRAY() WHERE modules_of_interest_json IS NULL");
  });
  await step('030-crm-auto-assignment',async()=>{
    await q("CREATE TABLE IF NOT EXISTS crm_assignment_settings (business_id INT PRIMARY KEY,enabled TINYINT(1) NOT NULL DEFAULT FALSE,fallback_salespeople_json JSON NOT NULL,rules_json JSON NOT NULL,updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  });
  await step('031-crm-message-templates',async()=>{
    await q("CREATE TABLE IF NOT EXISTS crm_message_templates (id INT AUTO_INCREMENT PRIMARY KEY,business_id INT NOT NULL,channel VARCHAR(20) NOT NULL,name VARCHAR(120) NOT NULL,subject VARCHAR(255) NULL,body TEXT NOT NULL,active TINYINT(1) NOT NULL DEFAULT TRUE,created_by INT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,KEY idx_crm_message_templates_business(business_id,active,channel)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  });
  await step('032-crm-lead-process-stages',async()=>{
    await q("ALTER TABLE crm_leads ALTER COLUMN stage SET DEFAULT 'new_lead'");
    await q("UPDATE crm_leads SET stage=CASE stage WHEN 'inquiry' THEN 'new_lead' WHEN 'opportunity' THEN 'negotiation' WHEN 'registered' THEN 'won' WHEN 'awaiting_payment' THEN 'negotiation' WHEN 'converted' THEN 'won' ELSE stage END,updated_at=updated_at WHERE stage IN ('inquiry','opportunity','registered','awaiting_payment','converted')");
    await q("UPDATE crm_lead_activities SET stage_after=CASE stage_after WHEN 'inquiry' THEN 'new_lead' WHEN 'opportunity' THEN 'negotiation' WHEN 'registered' THEN 'won' WHEN 'awaiting_payment' THEN 'negotiation' WHEN 'converted' THEN 'won' ELSE stage_after END WHERE stage_after IN ('inquiry','opportunity','registered','awaiting_payment','converted')");
  });
  await step('033-meta-lead-integrations',async()=>{
    await q("CREATE TABLE IF NOT EXISTS meta_integration_configs (business_id INT PRIMARY KEY,app_id VARCHAR(80) NOT NULL,page_id VARCHAR(80) NOT NULL,graph_api_version VARCHAR(12) NOT NULL DEFAULT 'v23.0',app_secret_encrypted TEXT NULL,page_access_token_encrypted TEXT NULL,verify_token_encrypted TEXT NULL,enabled TINYINT(1) NOT NULL DEFAULT 0,updated_by INT NULL,updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    await q("CREATE TABLE IF NOT EXISTS crm_integration_events (id BIGINT AUTO_INCREMENT PRIMARY KEY,business_id INT NOT NULL,provider VARCHAR(30) NOT NULL,event_id VARCHAR(100) NOT NULL,payload_json JSON NOT NULL,status VARCHAR(20) NOT NULL DEFAULT 'pending',attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,last_error VARCHAR(1000) NULL,lead_id INT NULL,received_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,processed_at TIMESTAMP NULL,processing_at TIMESTAMP NULL,next_attempt_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE KEY uq_crm_integration_event(business_id,provider,event_id),KEY idx_crm_integration_queue(provider,status,next_attempt_at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    await q("CREATE TABLE IF NOT EXISTS crm_lead_attributions (id BIGINT AUTO_INCREMENT PRIMARY KEY,business_id INT NOT NULL,lead_id INT NOT NULL,provider VARCHAR(30) NOT NULL,external_lead_id VARCHAR(100) NOT NULL,form_id VARCHAR(100) NULL,ad_id VARCHAR(100) NULL,campaign_id VARCHAR(100) NULL,source_created_at VARCHAR(40) NULL,metadata_json JSON NOT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE KEY uq_crm_lead_attribution(business_id,provider,external_lead_id),KEY idx_crm_attribution_lead(business_id,lead_id,created_at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  });
  await step('034-crm-inbound-follow-up',async()=>{
    await add('crm_assignment_settings','follow_up_delay_minutes','SMALLINT UNSIGNED NOT NULL DEFAULT 1440');
    await q("CREATE TABLE IF NOT EXISTS whatsapp_integration_configs (business_id INT PRIMARY KEY,phone_number_id VARCHAR(80) NOT NULL,app_secret_encrypted TEXT NULL,verify_token_encrypted TEXT NULL,enabled TINYINT(1) NOT NULL DEFAULT 0,updated_by INT NULL,updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  });
  await step('035-users-email-per-business',async()=>{
    const [indices]=await q('SHOW INDEX FROM users');
    const emailUnique=indices.filter(row=>row.Non_unique===0&&row.Column_name==='email'&&row.Key_name!=='PRIMARY');
    for(const index of emailUnique)await q(`ALTER TABLE users DROP INDEX \`${index.Key_name}\``);
    const [after]=await q('SHOW INDEX FROM users');
    if(!after.some(row=>row.Key_name==='uq_users_business_email'))await q('ALTER TABLE users ADD UNIQUE KEY uq_users_business_email(business_id,email)');
  });
  await step('036-mpesa-business-credentials',async()=>{
    await q("CREATE TABLE IF NOT EXISTS mpesa_integration_configs (business_id INT PRIMARY KEY,consumer_key_encrypted TEXT NULL,consumer_secret_encrypted TEXT NULL,shortcode_encrypted TEXT NULL,passkey_encrypted TEXT NULL,environment VARCHAR(20) NOT NULL DEFAULT 'sandbox',enabled TINYINT(1) NOT NULL DEFAULT 0,updated_by INT NULL,updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  });

  await step('037-whatsapp-daily-digest',async()=>{
    for(const[column,type]of [['access_token_encrypted','TEXT NULL'],['digest_enabled','TINYINT(1) NOT NULL DEFAULT 0'],['digest_phone','VARCHAR(30) NULL'],['digest_sent_on','DATE NULL']])await add('whatsapp_integration_configs',column,type);
  });

  await step('038-mpesa-collection-details',async()=>{
    for(const[column,type]of [['collection_type',"VARCHAR(20) NOT NULL DEFAULT 'paybill'"],['till_number_encrypted','TEXT NULL'],['nominated_number','VARCHAR(30) NULL'],['pull_shortcode','VARCHAR(20) NULL']])await add('mpesa_integration_configs',column,type);
    await q(`CREATE TABLE IF NOT EXISTS mpesa_api_logs (id BIGINT AUTO_INCREMENT PRIMARY KEY,business_id INT NOT NULL,direction VARCHAR(4) NOT NULL,kind VARCHAR(40) NOT NULL,status_code INT NULL,duration_ms INT NULL,summary VARCHAR(255) NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,KEY idx_mpesa_api_logs(business_id,created_at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  });

  await step('039-item-serials',async()=>{
    await q(`CREATE TABLE IF NOT EXISTS item_serials (id INT AUTO_INCREMENT PRIMARY KEY,business_id INT NOT NULL,item_id INT NOT NULL,serial_number VARCHAR(150) NOT NULL,colour VARCHAR(80) NULL,engine_number VARCHAR(100) NULL,lot_number VARCHAR(100) NULL,status VARCHAR(20) NOT NULL DEFAULT 'in_stock',order_id INT NULL,sale_id INT NULL,created_by INT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,UNIQUE KEY uq_item_serial(business_id,item_id,serial_number),KEY idx_item_serial_status(business_id,item_id,status)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await add('order_items','serials_json','JSON NULL');
    await add('sale_items','serials_json','JSON NULL');
  });

}
module.exports = { migrate };
