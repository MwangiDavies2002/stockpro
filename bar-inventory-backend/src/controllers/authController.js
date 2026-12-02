const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const {PACKAGES}=require('../utils/accessPolicy');
const {loadAccess}=require('../utils/accessService');
const { query, getClient } = require('../config/db');
const { verifyGoogleCredential } = require('../utils/googleIdentity');

function publicBusiness(row = {}) {
  if (!row.business_id && !row.id) return null;
  return {
    id: row.business_id ?? row.id,
    name: row.business_name ?? row.name,
    currency: row.currency || 'KES',
    timezone: row.timezone || 'Africa/Nairobi',
    locale: row.locale || 'en-KE',
    businessType: row.business_type,
    defaultTaxRate: Number(row.default_tax_rate || 0),
    taxNumber: row.tax_number || null,
    sellingPriceTaxType: row.selling_price_tax_type || 'inclusive',
    stockAccountingMethod: row.stock_accounting_method || 'weighted_average',
    defaultLowStockThreshold: Number(row.default_low_stock_threshold || 5),
    features: {
      posOffline: !!row.feature_pos_offline,
      multiCurrencySales: !!row.feature_multi_currency_sales,
      barcodeScanning: row.feature_barcode_scanning !== 0,
      serviceRepair: !!row.feature_service_repair,
    },
    financialYearStartMonth: Number(row.financial_year_start_month || 1),
  };
}

function publicUser(user) {
  return {
    id: user.id,
    business_id: user.business_id,
    name: user.name,
    email: user.email,
    username: user.username || null,
    role: user.role,
    is_owner: !!user.is_owner,
    phone: user.phone || null,
    business: publicBusiness(user),
  };
}

function signToken(user) {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
      business_id: user.business_id,
      is_owner: !!user.is_owner,
      currency: user.currency || 'KES',
      timezone: user.timezone || 'Africa/Nairobi',
      locale: user.locale || 'en-KE',
    },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
}

function validatePassword(password) {
  const value = String(password || '');
  if (value.length < 10 || !/[A-Z]/.test(value) || !/[a-z]/.test(value) || !/\d/.test(value)) {
    return 'Password must be at least 10 characters and include uppercase, lowercase, and a number';
  }
  return null;
}

async function getDefaultBusinessId() {
  const { rows } = await query('SELECT id FROM businesses ORDER BY id LIMIT 1');
  if (rows.length) return rows[0].id;
  const { insertId } = await query(
    `INSERT INTO businesses (name,currency,country,state,city,zip_code,landmark,timezone,locale)
     VALUES ('Default Business','KES','Kenya','Nairobi','Nairobi','00100','Main Branch','Africa/Nairobi','en-KE')`
  );
  return insertId;
}

async function register(req,res,next){return require('./userController').create(req,res,next);}

function requiredString(body, key, label = key) {
  const value = String(body[key] || '').trim();
  if (!value) throw Object.assign(new Error(`${label} is required`), { status: 400 });
  return value;
}

async function onboardBusiness(req, res, next) {
  const client = await getClient();
  try {
    const googleProfile = req.body.googleCredential ? await verifyGoogleCredential(req.body.googleCredential) : null;
    const plan=req.body.plan;
    const catalog=require('../utils/platformCatalog');
    if((await catalog.settings()).registrationEnabled===false)return res.status(403).json({message:'New business registration is currently closed'});
    if(!(await catalog.getPackage(plan))?.active)return res.status(400).json({message:'Choose a valid package'});
    const b = req.body.business || {};
    const s = req.body.settings || {};
    const o = req.body.owner || {};
    const businessName = requiredString(b, 'name', 'Business name');
    const currency = requiredString(b, 'currency', 'Currency').toUpperCase();
    const country = requiredString(b, 'country', 'Country');
    const state = requiredString(b, 'state', 'State');
    const city = requiredString(b, 'city', 'City');
    const zipCode = requiredString(b, 'zipCode', 'Zip code');
    const landmark = requiredString(b, 'landmark', 'Landmark');
    const timezone = requiredString(b, 'timezone', 'Time zone');
    const googleName = String(googleProfile?.name || '').trim().split(/\s+/);
    const firstName = String(o.firstName || googleName.shift() || '').trim();
    if (!firstName) return res.status(400).json({ message: 'First name is required' });
    const email = String(googleProfile?.email || o.email || '').trim().toLowerCase();
    if (!email) return res.status(400).json({ message: 'Email is required' });
    if (googleProfile && o.email && String(o.email).trim().toLowerCase() !== googleProfile.email) return res.status(400).json({ message: 'Owner email must match the verified Google account' });
    let username = String(o.username || email.split('@')[0]).trim().toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40);
    if (!username) username = `owner${Date.now()}`;
    const password = googleProfile ? require('crypto').randomBytes(32).toString('base64url') : requiredString(o, 'password', 'Password');
    if (!googleProfile) {
      const passwordError=validatePassword(password);if(passwordError)return res.status(400).json({message:passwordError});
      if (password !== String(o.confirmPassword || '')) return res.status(400).json({ message: 'Passwords do not match' });
    }
    if (!/^[A-Z]{3}$/.test(currency)) return res.status(400).json({ message: 'Currency must be a 3-letter ISO code' });
    const method = String(s.stockAccountingMethod || 'weighted_average');
    if (!['fifo','lifo','weighted_average'].includes(method)) return res.status(400).json({ message: 'Invalid stock accounting method' });
    const taxType = String(s.sellingPriceTaxType || 'inclusive');
    if (!['inclusive','exclusive'].includes(taxType)) return res.status(400).json({ message: 'Invalid selling price tax type' });
    const fyMonth = Number(s.financialYearStartMonth || 1);
    if (!Number.isInteger(fyMonth) || fyMonth < 1 || fyMonth > 12) return res.status(400).json({ message: 'Financial year start month is invalid' });

    const usernameBase = username.slice(0, 32);
    for (let attempt = 0; attempt < 5; attempt++) {
      const duplicate = await client.query('SELECT id FROM users WHERE username=?', [username]);
      if (!duplicate.rows.length) break;
      if (!googleProfile) return res.status(409).json({ message: 'Username already registered' });
      username = `${usernameBase}_${require('crypto').randomBytes(3).toString('hex')}`;
      if (attempt === 4) return res.status(409).json({ message: 'Could not allocate a username for this Google account. Please try again.' });
    }

    await client.query('BEGIN');
    const { insertId: businessId } = await client.query(
      `INSERT INTO businesses
       (name,start_date,currency,logo_url,website,contact_number,alternate_contact_number,country,state,city,zip_code,landmark,timezone,locale,business_type,business_type_other,default_tax_rate,tax_number,selling_price_tax_type,stock_accounting_method,default_low_stock_threshold,feature_pos_offline,feature_multi_currency_sales,feature_barcode_scanning,feature_service_repair,financial_year_start_month)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [businessName, b.startDate || null, currency, b.logoUrl || null, b.website || null, b.contactNumber || null, b.alternateContactNumber || null, country, state, city, zipCode, landmark, timezone, b.locale || 'en-KE', s.businessType || 'Retail', s.businessTypeOther || null, Number(s.defaultTaxRate || 0), s.taxNumber || null, taxType, method, Number(s.defaultLowStockThreshold || 5), !!s.featurePosOffline, !!s.featureMultiCurrencySales, s.featureBarcodeScanning !== false, !!s.featureServiceRepair, fyMonth]
    );
    await client.query('UPDATE businesses SET registration_plan=? WHERE id=?',[plan,businessId]);
    const { insertId: locationId } = await client.query(
      'INSERT INTO locations (business_id,name,address) VALUES (?,?,?)',
      [businessId, s.defaultBusinessLocation || 'Main Branch', `${city}, ${state}`]
    );
    const lastName = String(o.lastName || googleName.join(' ') || '').trim();
    const fullName = [firstName, lastName].filter(Boolean).join(' ');
    const hash = await bcrypt.hash(password, 12);
    const { insertId: userId } = await client.query(
      `INSERT INTO users (business_id,prefix,first_name,last_name,username,name,email,password,role,is_owner,phone,google_sub)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [businessId, o.prefix || null, firstName, lastName || null, username, fullName, email, hash, 'admin', 1, b.contactNumber || null, googleProfile?.sub || null]
    );
    await client.query('COMMIT');
    const { rows } = await query(
      `SELECT u.*, b.name AS business_name, b.currency, b.timezone, b.locale, b.business_type, b.default_tax_rate, b.tax_number,
              b.selling_price_tax_type, b.stock_accounting_method, b.default_low_stock_threshold,
              b.feature_pos_offline, b.feature_multi_currency_sales, b.feature_barcode_scanning, b.feature_service_repair, b.financial_year_start_month
       FROM users u LEFT JOIN businesses b ON b.id=u.business_id WHERE u.id=?`,
      [userId]
    );
    res.status(201).json({ token: signToken(rows[0]), user: publicUser(rows[0]), businessId, locationId });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally { client.release(); }
}

async function login(req, res, next) {
  try {
    const { email, password, businessId } = req.body;
    if (!email || !password) return res.status(400).json({ message: 'email and password required' });
    const { rows } = await query(
      `SELECT u.*, b.name AS business_name, b.currency, b.timezone, b.locale, b.business_type, b.default_tax_rate, b.tax_number,
              b.selling_price_tax_type, b.stock_accounting_method, b.default_low_stock_threshold,
              b.feature_pos_offline, b.feature_multi_currency_sales, b.feature_barcode_scanning, b.feature_service_repair, b.financial_year_start_month
       FROM users u LEFT JOIN businesses b ON b.id=u.business_id WHERE u.email=?${businessId?' AND u.business_id=?':''}`,
      businessId?[email,Number(businessId)]:[email]
    );
    const matches=[];for(const candidate of rows)if(candidate.active&&await bcrypt.compare(password,candidate.password))matches.push(candidate);
    if (!matches.length) return res.status(401).json({ message: 'Invalid credentials' });
    if (matches.length>1&&!businessId)return res.status(409).json({message:'Choose the business you want to sign in to',requiresBusinessSelection:true,businesses:matches.map(user=>({id:user.business_id,name:user.business_name||`Business ${user.business_id}`}))});
    const user=matches[0];
    res.json({ token: signToken(user), user: {...publicUser(user),access:await loadAccess(user)} });
  } catch (err) { next(err); }
}

function logout(_req, res) { res.json({ message: 'Logged out successfully' }); }

async function me(req, res, next) {
  try {
    const { rows } = await query(
      `SELECT u.id,u.business_id,u.name,u.email,u.username,u.role,u.is_owner,u.phone,u.created_at,
              b.name AS business_name, b.currency, b.timezone, b.locale, b.business_type, b.default_tax_rate, b.tax_number,
              b.selling_price_tax_type, b.stock_accounting_method, b.default_low_stock_threshold,
              b.feature_pos_offline, b.feature_multi_currency_sales, b.feature_barcode_scanning, b.feature_service_repair, b.financial_year_start_month
       FROM users u LEFT JOIN businesses b ON b.id=u.business_id WHERE u.id=?`,
      [req.user.id]
    );
    if (!rows.length) return res.status(404).json({ message: 'User not found' });
    res.json({...publicUser(rows[0]),access:req.user.access});
  } catch (err) { next(err); }
}

async function googleAuth(req, res, next) {
  try {
    const profile = await verifyGoogleCredential(req.body.credential || req.body.token);
    const { email } = profile;

    const { rows } = await query(
      `SELECT u.*, b.name AS business_name, b.currency, b.timezone, b.locale, b.business_type, b.default_tax_rate, b.tax_number,
              b.selling_price_tax_type, b.stock_accounting_method, b.default_low_stock_threshold,
              b.feature_pos_offline, b.feature_multi_currency_sales, b.feature_barcode_scanning, b.feature_service_repair, b.financial_year_start_month
       FROM users u LEFT JOIN businesses b ON b.id=u.business_id WHERE u.email=?`,
      [email]
    );

    if (rows.length) {
      const user = rows[0];
      if (!user.active) return res.status(403).json({ message: 'Account is inactive' });
      if (user.google_sub && user.google_sub !== profile.sub) return res.status(403).json({ message: 'This Google account is not linked to the selected StockPro user' });
      if (!user.google_sub) {
        const linked = await query('UPDATE users SET google_sub=? WHERE id=? AND business_id=? AND google_sub IS NULL', [profile.sub, user.id, user.business_id]);
        if (!linked.rowCount) {
          const current = await query('SELECT google_sub FROM users WHERE id=? AND business_id=?', [user.id, user.business_id]);
          if (current.rows[0]?.google_sub !== profile.sub) return res.status(403).json({ message: 'This Google account is already linked to a different identity' });
        }
      }
      return res.json({ token: signToken(user), user: { ...publicUser(user), access: await loadAccess(user) } });
    }

    // If user doesn't exist, we can't easily "sign up" in a multi-tenant system without a business_id.
    // We'll return a 404 and suggest onboarding.
    return res.status(404).json({
      message: 'No account is linked to this Google email. Continue business registration to create a workspace.',
      suggestOnboarding: true,
      email,
      name: profile.name
    });
  } catch (err) { next(err); }
}

module.exports = { register, onboardBusiness, login, logout, me, googleAuth };
