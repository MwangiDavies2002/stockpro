const { query } = require('../config/db');
const { getBusinessId } = require('../utils/tenant');
const { assignSalesperson } = require('../services/crmAssignment');

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const text = (value, label, max, required = false) => {
  if (value !== undefined && value !== null && typeof value === 'object') fail(`Invalid ${label}`);
  const result = String(value ?? '').trim();
  if (result.length > max || (required && !result)) fail(`${label} is required and must be ${max} characters or fewer`);
  return result || null;
};
const json = value => { try { return typeof value === 'string' ? JSON.parse(value) : value; } catch { return []; } };
const dbDate = value => value ? String(value).replace('T',' ') : null;
const LEAD_STAGES=['new_lead','contact_attempted','contacted','qualified','demo_scheduled','demo_completed','negotiation','won','lost'];

async function getLeads(req,res,next){try{const businessId=getBusinessId(req);const [leads,activities]=await Promise.all([
  query(`SELECT l.*,p.name package_name,COALESCE((SELECT SUM(a.id IS NOT NULL) FROM crm_lead_activities a WHERE a.business_id=l.business_id AND a.lead_id=l.id),0) activity_count FROM crm_leads l LEFT JOIN crm_packages p ON p.id=l.package_id AND p.business_id=l.business_id WHERE l.business_id=? ORDER BY l.updated_at DESC,l.id DESC`,[businessId]),
  query(`SELECT a.*,l.name lead_name FROM crm_lead_activities a JOIN crm_leads l ON l.id=a.lead_id AND l.business_id=a.business_id WHERE a.business_id=? ORDER BY a.created_at DESC`,[businessId])
]);res.json({leads:leads.rows.map(l=>({...l,interested_plans:json(l.interested_plans_json),modules_of_interest:json(l.modules_of_interest_json)})),activities:activities.rows});}catch(e){next(e);}}
async function getLead(req,res,next){try{const id=Number(req.params.id),businessId=getBusinessId(req);const {rows}=await query('SELECT l.*,p.name package_name,c.name customer_name FROM crm_leads l LEFT JOIN crm_packages p ON p.id=l.package_id AND p.business_id=l.business_id LEFT JOIN customers c ON c.id=l.customer_id AND c.business_id=l.business_id WHERE l.id=? AND l.business_id=?',[id,businessId]);if(!rows.length)return res.status(404).json({message:'Lead not found'});const {rows:activities}=await query('SELECT * FROM crm_lead_activities WHERE lead_id=? AND business_id=? ORDER BY created_at DESC',[id,businessId]);res.json({...rows[0],interested_plans:json(rows[0].interested_plans_json),modules_of_interest:json(rows[0].modules_of_interest_json),activities});}catch(e){next(e);}}
async function saveLead(req,res,next){try{
  const businessId=getBusinessId(req),b=req.body,name=text(b.name,'Lead name',150,true),company=text(b.company,'Company',150),phone=text(b.phone,'Phone',30),email=text(b.email,'Email',150),source=text(b.source,'Source',120),reference=text(b.reference,'Reference',40),stage=b.stage||'new_lead',priority=b.priority||'normal',score=Number(b.qualificationScore??0),chance=Number(b.winChance??10),revenue=Number(b.expectedRevenue??0),paid=Number(b.paidAmount??0),packageId=b.packageId?Number(b.packageId):null;
  if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail('Enter a valid email');if(!LEAD_STAGES.includes(stage))fail('Choose a valid pipeline stage');if(!['low','normal','high','urgent'].includes(priority))fail('Choose a valid priority');if(!Number.isInteger(score)||score<0||score>100||!Number.isInteger(chance)||chance<0||chance>100)fail('Scores and win chance must be from 0 to 100');if(!Number.isFinite(revenue)||revenue<0||!Number.isFinite(paid)||paid<0)fail('Enter valid revenue and paid amounts');
  let packageRow=null;if(packageId){packageRow=(await query('SELECT id,price FROM crm_packages WHERE id=? AND business_id=?',[packageId,businessId])).rows[0];if(!packageRow)fail('Choose a package belonging to this business');}
  const customerId=Number(b.customerId)||null;if(customerId&&!(await query('SELECT id FROM customers WHERE id=? AND business_id=?',[customerId,businessId])).rows.length)fail('Choose a customer belonging to this business');
  const list=(value,label,maxItems,maxLength)=>{if(value==null)return[];if(!Array.isArray(value)||value.length>maxItems)fail(`Choose up to ${maxItems} ${label.toLowerCase()}`);return value.map(item=>text(item,label,maxLength,true));};
  const plans=list(b.interestedPlans,'Plan',30,120),modules=list(b.modulesOfInterest,'Module of interest',80,100),monthlyBudget=b.monthlyBudget===''||b.monthlyBudget==null?null:Number(b.monthlyBudget),usersCount=b.usersCount===''||b.usersCount==null?null:Number(b.usersCount),branchesCount=b.branchesCount===''||b.branchesCount==null?null:Number(b.branchesCount),quotationAmount=b.quotationAmount===''||b.quotationAmount==null?null:Number(b.quotationAmount),paymentRequired=b.paymentRequiredToConvert===''||b.paymentRequiredToConvert==null?null:Number(b.paymentRequiredToConvert);
  if([monthlyBudget,quotationAmount,paymentRequired].some(value=>value!==null&&(!Number.isFinite(value)||value<0))||[usersCount,branchesCount].some(value=>value!==null&&(!Number.isInteger(value)||value<0)))fail('Enter valid budget, quote and customer size values');
  const decisionMaker=b.decisionMaker||null;if(decisionMaker&&!['yes','no','unknown'].includes(decisionMaker))fail('Choose a valid decision-maker response');
  const dateOnly=(value,label)=>{const result=text(value,label,10);if(result&&!/^\d{4}-\d{2}-\d{2}$/.test(result))fail(`Enter a valid ${label.toLowerCase()}`);return result;};
  const id=req.params.id?Number(req.params.id):null;
  let salesperson=text(b.salesperson,'Salesperson',120);
  if(!id&&!salesperson)salesperson=await assignSalesperson(businessId,{city:b.city,source});
  const fields=[name,company,phone,email,reference,stage,source,score,revenue,chance,text(b.quotation,'Quotation',150),paid,priority,salesperson,dbDate(text(b.nextFollowUp,'Next follow-up',20)),text(b.nextAction,'Next action',180),text(b.lostReason,'Lost reason',300),customerId,packageId,packageId?(Number(b.packagePrice??packageRow.price)):null,text(b.city,'City / town',100),text(b.industry,'Industry',100),text(b.sourceDetail,'Source detail',180),JSON.stringify(plans),JSON.stringify(modules),text(b.needs,'What they need',8000),monthlyBudget,decisionMaker,text(b.buyTiming,'Buying timeframe',40),usersCount,branchesCount,dateOnly(b.expectedCloseDate,'Expected close date'),quotationAmount,dateOnly(b.quotationSentDate,'Quotation sent date'),paymentRequired];
  if(fields[14]&&!/^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2})?$/.test(fields[14]))fail('Enter a valid follow-up date and time');
  if(fields[19]!==null&&(!Number.isFinite(fields[19])||fields[19]<0))fail('Enter a valid package price');
  const extendedColumns=',city=?,industry=?,source_detail=?,interested_plans_json=?,modules_of_interest_json=?,needs=?,monthly_budget=?,decision_maker=?,buy_timing=?,users_count=?,branches_count=?,expected_close_date=?,quotation_amount=?,quotation_sent_date=?,payment_required_to_convert=?';
  if(id){const result=await query(`UPDATE crm_leads SET name=?,company=?,phone=?,email=?,reference=?,stage=?,source=?,qualification_score=?,expected_revenue=?,win_chance=?,quotation=?,paid_amount=?,priority=?,salesperson=?,next_follow_up=?,next_action=?,lost_reason=?,customer_id=?,package_id=?,package_price=?${extendedColumns} WHERE id=? AND business_id=?`,[...fields,id,businessId]);if(!result.rowCount)return res.status(404).json({message:'Lead not found'});}
  else{fields.splice(0,0,businessId);fields.push(req.user?.id||null);const result=await query('INSERT INTO crm_leads (business_id,name,company,phone,email,reference,stage,source,qualification_score,expected_revenue,win_chance,quotation,paid_amount,priority,salesperson,next_follow_up,next_action,lost_reason,customer_id,package_id,package_price,city,industry,source_detail,interested_plans_json,modules_of_interest_json,needs,monthly_budget,decision_maker,buy_timing,users_count,branches_count,expected_close_date,quotation_amount,quotation_sent_date,payment_required_to_convert,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',fields);req.params.id=result.insertId;if(!reference)await query('UPDATE crm_leads SET reference=? WHERE id=? AND business_id=?',[`LD-${String(result.insertId).padStart(6,'0')}`,result.insertId,businessId]);}
  const {rows}=await query(`SELECT l.*,p.name package_name,c.name customer_name FROM crm_leads l LEFT JOIN crm_packages p ON p.id=l.package_id AND p.business_id=l.business_id LEFT JOIN customers c ON c.id=l.customer_id AND c.business_id=l.business_id WHERE l.id=? AND l.business_id=?`,[req.params.id,businessId]);res.status(id?200:201).json({...rows[0],interested_plans:json(rows[0].interested_plans_json),modules_of_interest:json(rows[0].modules_of_interest_json)});
}catch(e){next(e);}}
async function logLeadActivity(req,res,next){try{
  const businessId=getBusinessId(req),id=Number(req.params.id),{rows:existing}=await query('SELECT * FROM crm_leads WHERE id=? AND business_id=?',[id,businessId]);if(!existing.length)return res.status(404).json({message:'Lead not found'});
  const b=req.body,kind=text(b.kind,'Contact type',30,true);if(!['phone_call','email','meeting','message','note','other'].includes(kind))fail('Choose a valid contact type');const direction=b.direction||'outbound';if(!['outbound','inbound'].includes(direction))fail('Choose a valid direction');const minutes=b.minutes===''||b.minutes==null?null:Number(b.minutes);if(minutes!==null&&(!Number.isInteger(minutes)||minutes<0||minutes>1440))fail('Minutes must be from 0 to 1,440');const stage=b.stageAfter||existing[0].stage;if(!LEAD_STAGES.includes(stage))fail('Choose a valid pipeline stage');const follow=text(b.nextFollowUp,'Next follow-up',20),when=dbDate(text(b.when,'Contact time',20));if(follow&&!/^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2})?$/.test(follow))fail('Enter a valid follow-up date and time');if(when&&!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(when))fail('Enter a valid contact date and time');
  await query('INSERT INTO crm_lead_activities (business_id,lead_id,kind,direction,outcome,spoke_with,minutes,discussion,next_follow_up,next_action,stage_after,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',[businessId,id,kind,direction,text(b.outcome,'Outcome',100),text(b.spokeWith,'Spoke with',120),minutes,text(b.discussion,'Discussion',8000),dbDate(follow),text(b.nextAction,'Next action',180),stage,req.user?.id||null,when]);
  await query('UPDATE crm_leads SET stage=?,next_follow_up=?,next_action=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND business_id=?',[stage,dbDate(follow),text(b.nextAction,'Next action',180),id,businessId]);const{rows}=await query('SELECT * FROM crm_lead_activities WHERE lead_id=? AND business_id=? ORDER BY id DESC LIMIT 1',[id,businessId]);res.status(201).json(rows[0]);
}catch(e){next(e);}}
async function getMessageTemplates(req,res,next){try{const businessId=getBusinessId(req);const{rows}=await query('SELECT id,channel,name,subject,body,active,created_at,updated_at FROM crm_message_templates WHERE business_id=? ORDER BY active DESC,channel,name',[businessId]);res.json(rows);}catch(e){next(e);}}
async function saveMessageTemplate(req,res,next){try{if(!req.user?.is_owner&&req.user?.role!=='admin')fail('Only an owner or administrator can manage message templates',403);const businessId=getBusinessId(req),b=req.body,channel=text(b.channel,'Channel',20,true),name=text(b.name,'Template name',120,true),subject=text(b.subject,'Subject',255),body=text(b.body,'Message',4000,true);if(!['whatsapp','email'].includes(channel))fail('Choose WhatsApp or email');if(channel==='email'&&!subject)fail('Email templates need a subject');const id=req.params.id?Number(req.params.id):null;if(id){const{rowCount}=await query('UPDATE crm_message_templates SET channel=?,name=?,subject=?,body=?,active=? WHERE id=? AND business_id=?',[channel,name,subject,body,b.active===false?0:1,id,businessId]);if(!rowCount)return res.status(404).json({message:'Template not found'});}else{await query('INSERT INTO crm_message_templates (business_id,channel,name,subject,body,active,created_by) VALUES (?,?,?,?,?,?,?)',[businessId,channel,name,subject,body,b.active===false?0:1,req.user?.id||null]);}const{rows}=await query('SELECT id,channel,name,subject,body,active,created_at,updated_at FROM crm_message_templates WHERE business_id=? ORDER BY active DESC,channel,name',[businessId]);res.status(id?200:201).json(rows);}catch(e){next(e);}}
async function registerLead(req,res,next){try{const businessId=getBusinessId(req),id=Number(req.params.id),{rows}=await query('SELECT * FROM crm_leads WHERE id=? AND business_id=?',[id,businessId]);if(!rows.length)return res.status(404).json({message:'Lead not found'});let customerId=Number(req.body.customerId)||null;if(customerId){if(!(await query('SELECT id FROM customers WHERE id=? AND business_id=?',[customerId,businessId])).rows.length)fail('Choose an existing customer in this business');}else{const lead=rows[0],result=await query('INSERT INTO customers (business_id,name,phone,email,contact_type,entity_type,currency_code,credit_limit,balance,active) VALUES (?,?,?,?,?,?,?,?,?,1)',[businessId,lead.company||lead.name,lead.phone,lead.email,'customer','business','KES',0,0]);customerId=result.insertId;}await query("UPDATE crm_leads SET customer_id=?,stage='won',updated_at=CURRENT_TIMESTAMP WHERE id=? AND business_id=?",[customerId,id,businessId]);const{rows:customer}=await query('SELECT * FROM customers WHERE id=? AND business_id=?',[customerId,businessId]);res.status(201).json({customer:customer[0],message:'Lead linked to customer register'});}catch(e){next(e);}}

async function overview(req, res, next) {
  try {
    const businessId = getBusinessId(req);
    const [customers, activities, packages, assignments] = await Promise.all([
      query(`SELECT c.id,c.name,c.phone,c.email,c.customer_group,c.assigned_to,c.balance,c.active,COALESCE(cp.stage,'customer') stage,cp.source,COALESCE(cp.estimated_value,0) estimated_value,
        (SELECT MAX(a.created_at) FROM crm_activities a WHERE a.business_id=c.business_id AND a.customer_id=c.id) last_activity,
        (SELECT MIN(a.next_follow_up) FROM crm_activities a WHERE a.business_id=c.business_id AND a.customer_id=c.id AND a.next_follow_up>=CURDATE()) next_follow_up
        FROM customers c LEFT JOIN crm_profiles cp ON cp.customer_id=c.id AND cp.business_id=c.business_id WHERE c.business_id=? ORDER BY c.name`, [businessId]),
      query(`SELECT a.*,c.name customer_name FROM crm_activities a JOIN customers c ON c.id=a.customer_id AND c.business_id=a.business_id WHERE a.business_id=? ORDER BY a.created_at DESC LIMIT 100`, [businessId]),
      query('SELECT * FROM crm_packages WHERE business_id=? ORDER BY active DESC,name', [businessId]),
      query(`SELECT cp.*,c.name customer_name,p.name package_name FROM crm_customer_packages cp JOIN customers c ON c.id=cp.customer_id AND c.business_id=cp.business_id JOIN crm_packages p ON p.id=cp.package_id AND p.business_id=cp.business_id WHERE cp.business_id=? ORDER BY cp.created_at DESC`, [businessId]),
    ]);
    res.json({ customers: customers.rows, activities: activities.rows, packages: packages.rows.map(p => ({ ...p, features: json(p.features_json) })), assignments: assignments.rows });
  } catch (e) { next(e); }
}

async function addActivity(req, res, next) {
  try {
    const businessId=getBusinessId(req), customerId=Number(req.body.customerId);
    if (!Number.isInteger(customerId) || !(await query('SELECT id FROM customers WHERE id=? AND business_id=?',[customerId,businessId])).rows.length) fail('Choose a valid customer');
    const kind=text(req.body.kind,'Activity type',30,true), title=text(req.body.title,'Title',180,true), notes=text(req.body.notes,'Notes',5000), follow=text(req.body.nextFollowUp,'Follow-up date',10);
    if (!['call','email','meeting','note','task'].includes(kind)) fail('Choose a valid activity type');
    if (follow && !/^\d{4}-\d{2}-\d{2}$/.test(follow)) fail('Enter a valid follow-up date');
    const result=await query('INSERT INTO crm_activities (business_id,customer_id,kind,title,notes,next_follow_up,created_by) VALUES (?,?,?,?,?,?,?)',[businessId,customerId,kind,title,notes,follow,req.user?.id||null]);
    const {rows}=await query('SELECT a.*,c.name customer_name FROM crm_activities a JOIN customers c ON c.id=a.customer_id WHERE a.id=? AND a.business_id=?',[result.insertId,businessId]);
    res.status(201).json(rows[0]);
  } catch(e){next(e);}
}

async function updateProfile(req,res,next){
  try{
    const businessId=getBusinessId(req),customerId=Number(req.params.id),stage=text(req.body.stage,'Stage',24,true),source=text(req.body.source,'Source',120),estimatedValue=Number(req.body.estimatedValue||0);
    if(!['lead','qualified','proposal','customer','inactive','lost'].includes(stage))fail('Choose a valid pipeline stage');
    if(!Number.isFinite(estimatedValue)||estimatedValue<0||estimatedValue>999999999)fail('Enter a valid estimated value');
    if(!(await query('SELECT id FROM customers WHERE id=? AND business_id=?',[customerId,businessId])).rows.length)return res.status(404).json({message:'Customer not found'});
    await query(`INSERT INTO crm_profiles (business_id,customer_id,stage,source,estimated_value) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE stage=VALUES(stage),source=VALUES(source),estimated_value=VALUES(estimated_value)`,[businessId,customerId,stage,source,estimatedValue]);
    const {rows}=await query('SELECT customer_id,stage,source,estimated_value FROM crm_profiles WHERE customer_id=? AND business_id=?',[customerId,businessId]);res.json(rows[0]);
  }catch(e){next(e);}
}

async function savePackage(req,res,next){
  try{
    const businessId=getBusinessId(req), name=text(req.body.name,'Package name',120,true), description=text(req.body.description,'Description',2000), currency=(text(req.body.currency,'Currency',3)||'KES').toUpperCase(), price=Number(req.body.price);
    if(!/^[A-Z]{3}$/.test(currency))fail('Enter a valid three-letter currency');
    if(!Number.isFinite(price)||price<0||price>999999999)fail('Enter a valid package price');
    const features=Array.isArray(req.body.features)?req.body.features.map(x=>text(x,'Feature',160,true)).filter(Boolean):[];
    if(features.length>30)fail('A package can have up to 30 features');
    const id=req.params.id?Number(req.params.id):null, active=req.body.active===false?0:1;
    if(id){const result=await query('UPDATE crm_packages SET name=?,description=?,price=?,currency=?,features_json=?,active=? WHERE id=? AND business_id=?',[name,description,price,currency,JSON.stringify(features),active,id,businessId]);if(!result.rowCount)return res.status(404).json({message:'Package not found'});}
    else{const result=await query('INSERT INTO crm_packages (business_id,name,description,price,currency,features_json,active) VALUES (?,?,?,?,?,?,?)',[businessId,name,description,price,currency,JSON.stringify(features),active]);req.params.id=result.insertId;}
    const {rows}=await query('SELECT * FROM crm_packages WHERE id=? AND business_id=?',[req.params.id,businessId]);
    res.status(id?200:201).json({...rows[0],features:json(rows[0].features_json)});
  }catch(e){if(e.code==='ER_DUP_ENTRY')return res.status(409).json({message:'A package with that name already exists'});next(e);}
}

async function assignPackage(req,res,next){
  try{
    const businessId=getBusinessId(req), customerId=Number(req.body.customerId), packageId=Number(req.body.packageId), status=req.body.status||'proposed';
    if(!['proposed','active','paused','ended'].includes(status))fail('Choose a valid package status');
    const {rows}=await query('SELECT id,price FROM crm_packages WHERE id=? AND business_id=? AND active=1',[packageId,businessId]);
    if(!rows.length)fail('Choose an active package');
    if(!(await query('SELECT id FROM customers WHERE id=? AND business_id=?',[customerId,businessId])).rows.length)fail('Choose a valid customer');
    const price=req.body.price===undefined?Number(rows[0].price):Number(req.body.price);if(!Number.isFinite(price)||price<0)fail('Enter a valid price');
    const start=text(req.body.startDate,'Start date',10),end=text(req.body.endDate,'End date',10),notes=text(req.body.notes,'Notes',2000);
    const result=await query('INSERT INTO crm_customer_packages (business_id,customer_id,package_id,price,status,start_date,end_date,notes) VALUES (?,?,?,?,?,?,?,?)',[businessId,customerId,packageId,price,status,start||null,end||null,notes]);
    const saved=await query('SELECT cp.*,c.name customer_name,p.name package_name FROM crm_customer_packages cp JOIN customers c ON c.id=cp.customer_id AND c.business_id=cp.business_id JOIN crm_packages p ON p.id=cp.package_id AND p.business_id=cp.business_id WHERE cp.id=? AND cp.business_id=?',[result.insertId,businessId]);res.status(201).json(saved.rows[0]);
  }catch(e){next(e);}
}

async function getAssignmentSettings(req,res,next){
  try{
    const businessId=getBusinessId(req);
    const [settings,people]=await Promise.all([
      query('SELECT enabled,fallback_salespeople_json,rules_json FROM crm_assignment_settings WHERE business_id=?',[businessId]),
      query('SELECT id,name,role FROM users WHERE business_id=? AND active=1 ORDER BY name',[businessId]),
    ]);
    const row=settings.rows[0];
    res.json({enabled:!!row?.enabled,fallbackSalespeople:row?json(row.fallback_salespeople_json):[],rules:row?json(row.rules_json):[],salespeople:people.rows});
  }catch(e){next(e);}
}

async function saveAssignmentSettings(req,res,next){
  try{
    if(!req.user?.is_owner&&req.user?.role!=='admin')return res.status(403).json({message:'Only an owner or administrator can change assignment rules'});
    const businessId=getBusinessId(req),body=req.body||{};
    if(typeof body.enabled!=='boolean')fail('Choose whether automatic assignment is enabled');
    const {rows:people}=await query('SELECT name FROM users WHERE business_id=? AND active=1 ORDER BY name',[businessId]);
    const canonical=new Map(people.map(row=>[String(row.name).trim().toLocaleLowerCase(),row.name]));
    const team=(value,label)=>{
      if(!Array.isArray(value)||value.length>50)fail(`Choose up to 50 ${label.toLowerCase()}`);
      const names=value.map(name=>{
        const cleanName=text(name,'Salesperson',120,true),valid=canonical.get(String(cleanName||'').toLocaleLowerCase());
        if(!valid)fail('Choose active salespeople from this business');
        return valid;
      });
      return [...new Map(names.map(name=>[name.toLocaleLowerCase(),name])).values()];
    };
    const fallback=team(body.fallbackSalespeople,'fallback salespeople');
    if(!Array.isArray(body.rules)||body.rules.length>30)fail('Add up to 30 assignment rules');
    const rules=body.rules.map(rule=>{
      if(!rule||typeof rule!=='object'||Array.isArray(rule))fail('Invalid assignment rule');
      const city=text(rule.city,'City or town',100),source=text(rule.source,'Lead source',120),salespeople=team(rule.salespeople,'rule salespeople');
      if(!city&&!source)fail('Each rule must match a city or lead source');
      if(!salespeople.length)fail('Choose at least one salesperson for every rule');
      return{city,source,salespeople};
    });
    if(body.enabled&&!fallback.length&&!rules.length)fail('Add a fallback salesperson or at least one rule before enabling automatic assignment');
    await query('INSERT INTO crm_assignment_settings (business_id,enabled,fallback_salespeople_json,rules_json) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE enabled=VALUES(enabled),fallback_salespeople_json=VALUES(fallback_salespeople_json),rules_json=VALUES(rules_json)',[businessId,body.enabled?1:0,JSON.stringify(fallback),JSON.stringify(rules)]);
    res.json({enabled:body.enabled,fallbackSalespeople:fallback,rules});
  }catch(e){next(e);}
}

module.exports={overview,getLeads,getLead,saveLead,logLeadActivity,getMessageTemplates,saveMessageTemplate,registerLead,updateProfile,addActivity,savePackage,assignPackage,getAssignmentSettings,saveAssignmentSettings};
