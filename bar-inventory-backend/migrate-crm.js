require('dotenv').config();
const { query } = require('./src/config/db');

async function migrate() {
  await query(`CREATE TABLE IF NOT EXISTS crm_leads (
    id INT AUTO_INCREMENT PRIMARY KEY, business_id INT NOT NULL, name VARCHAR(150) NOT NULL,
    company VARCHAR(150) NULL, phone VARCHAR(30) NULL, email VARCHAR(150) NULL, reference VARCHAR(40) NULL,
    stage VARCHAR(24) NOT NULL DEFAULT 'new_lead', source VARCHAR(120) NULL,
    qualification_score TINYINT UNSIGNED NOT NULL DEFAULT 0, expected_revenue DECIMAL(15,2) NOT NULL DEFAULT 0,
    win_chance TINYINT UNSIGNED NOT NULL DEFAULT 10, quotation VARCHAR(150) NULL, paid_amount DECIMAL(15,2) NOT NULL DEFAULT 0,
    priority VARCHAR(12) NOT NULL DEFAULT 'normal', salesperson VARCHAR(120) NULL, next_follow_up DATETIME NULL,
    next_action VARCHAR(180) NULL, lost_reason VARCHAR(300) NULL, customer_id INT NULL, package_id INT NULL,
    package_price DECIMAL(15,2) NULL, created_by INT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY idx_crm_leads_pipeline (business_id,stage,updated_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  for (const [column,type] of [['city','VARCHAR(100) NULL'],['industry','VARCHAR(100) NULL'],['source_detail','VARCHAR(180) NULL'],['interested_plans_json','JSON NULL'],['modules_of_interest_json','JSON NULL'],['needs','TEXT NULL'],['monthly_budget','DECIMAL(15,2) NULL'],['decision_maker','VARCHAR(20) NULL'],['buy_timing','VARCHAR(40) NULL'],['users_count','INT NULL'],['branches_count','INT NULL'],['expected_close_date','DATE NULL'],['quotation_amount','DECIMAL(15,2) NULL'],['quotation_sent_date','DATE NULL'],['payment_required_to_convert','DECIMAL(15,2) NULL']]) {
    if (!(await query(`SHOW COLUMNS FROM crm_leads LIKE '${column}'`)).rows.length) await query(`ALTER TABLE crm_leads ADD COLUMN ${column} ${type}`);
  }
  await query(`CREATE TABLE IF NOT EXISTS crm_lead_activities (
    id INT AUTO_INCREMENT PRIMARY KEY, business_id INT NOT NULL, lead_id INT NOT NULL, kind VARCHAR(30) NOT NULL,
    direction VARCHAR(24) NULL, outcome VARCHAR(100) NULL, spoke_with VARCHAR(120) NULL, minutes SMALLINT UNSIGNED NULL,
    discussion TEXT NULL, next_follow_up DATETIME NULL, next_action VARCHAR(180) NULL, stage_after VARCHAR(24) NULL,
    created_by INT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_crm_lead_activity (business_id,lead_id,created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await query(`CREATE TABLE IF NOT EXISTS crm_profiles (
    id INT AUTO_INCREMENT PRIMARY KEY, business_id INT NOT NULL, customer_id INT NOT NULL,
    stage VARCHAR(24) NOT NULL DEFAULT 'customer', source VARCHAR(120) NULL,
    estimated_value DECIMAL(15,2) NOT NULL DEFAULT 0, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_crm_profile_customer (business_id, customer_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await query(`CREATE TABLE IF NOT EXISTS crm_activities (
    id INT AUTO_INCREMENT PRIMARY KEY, business_id INT NOT NULL, customer_id INT NOT NULL,
    kind VARCHAR(30) NOT NULL, title VARCHAR(180) NOT NULL, notes TEXT NULL,
    next_follow_up DATE NULL, created_by INT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_crm_activity_business (business_id, created_at), KEY idx_crm_activity_customer (business_id, customer_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await query(`CREATE TABLE IF NOT EXISTS crm_packages (
    id INT AUTO_INCREMENT PRIMARY KEY, business_id INT NOT NULL, name VARCHAR(120) NOT NULL,
    description TEXT NULL, price DECIMAL(15,2) NOT NULL DEFAULT 0, currency VARCHAR(3) NOT NULL DEFAULT 'KES',
    features_json JSON NOT NULL, active TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_crm_package_name (business_id, name)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await query(`CREATE TABLE IF NOT EXISTS crm_customer_packages (
    id INT AUTO_INCREMENT PRIMARY KEY, business_id INT NOT NULL, customer_id INT NOT NULL, package_id INT NOT NULL,
    price DECIMAL(15,2) NOT NULL, status VARCHAR(20) NOT NULL DEFAULT 'proposed', start_date DATE NULL,
    end_date DATE NULL, notes TEXT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_crm_assignment_business (business_id, customer_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await query("ALTER TABLE crm_leads ALTER COLUMN stage SET DEFAULT 'new_lead'");
  await query("UPDATE crm_leads SET stage=CASE stage WHEN 'inquiry' THEN 'new_lead' WHEN 'opportunity' THEN 'negotiation' WHEN 'registered' THEN 'won' WHEN 'awaiting_payment' THEN 'negotiation' WHEN 'converted' THEN 'won' ELSE stage END,updated_at=updated_at WHERE stage IN ('inquiry','opportunity','registered','awaiting_payment','converted')");
  await query("UPDATE crm_lead_activities SET stage_after=CASE stage_after WHEN 'inquiry' THEN 'new_lead' WHEN 'opportunity' THEN 'negotiation' WHEN 'registered' THEN 'won' WHEN 'awaiting_payment' THEN 'negotiation' WHEN 'converted' THEN 'won' ELSE stage_after END WHERE stage_after IN ('inquiry','opportunity','registered','awaiting_payment','converted')");
  console.log('CRM tables are ready.');
}
migrate().catch(error => { console.error(error); process.exitCode = 1; });
