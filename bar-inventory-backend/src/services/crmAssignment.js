const {randomInt}=require('node:crypto');
const {query}=require('../config/db');

const parse=value=>{try{return typeof value==='string'?JSON.parse(value):value;}catch{return[];}};
const norm=value=>String(value||'').trim().toLocaleLowerCase();

async function assignSalesperson(businessId,{city,source}){
  const {rows}=await query('SELECT enabled,fallback_salespeople_json,rules_json FROM crm_assignment_settings WHERE business_id=?',[businessId]);
  const settings=rows[0];
  if(!settings||!settings.enabled)return null;
  const rules=parse(settings.rules_json)||[];
  const matchingRule=rules.find(rule=>(!rule.city||norm(rule.city)===norm(city))&&(!rule.source||norm(rule.source)===norm(source)));
  const configuredPool=matchingRule?.salespeople?.length?matchingRule.salespeople:parse(settings.fallback_salespeople_json)||[];
  if(!configuredPool.length)return null;

  const active=await query(`SELECT name FROM users WHERE business_id=? AND active=1 AND name IN (${configuredPool.map(()=>'?').join(',')})`,[businessId,...configuredPool]);
  const activeByName=new Map(active.rows.map(row=>[norm(row.name),row.name]));
  let pool=configuredPool.map(name=>activeByName.get(norm(name))).filter(Boolean);
  if(!pool.length&&matchingRule){
    const fallback=parse(settings.fallback_salespeople_json)||[];
    if(fallback.length){
      const eligible=await query(`SELECT name FROM users WHERE business_id=? AND active=1 AND name IN (${fallback.map(()=>'?').join(',')})`,[businessId,...fallback]);
      const names=new Map(eligible.rows.map(row=>[norm(row.name),row.name]));
      pool=fallback.map(name=>names.get(norm(name))).filter(Boolean);
    }
  }
  if(!pool.length)return null;

  const workload=await query(`SELECT salesperson,COUNT(*) AS open_count FROM crm_leads WHERE business_id=? AND stage NOT IN ('won','lost') AND salesperson IN (${pool.map(()=>'?').join(',')}) GROUP BY salesperson`,[businessId,...pool]);
  const counts=new Map(workload.rows.map(row=>[norm(row.salesperson),Number(row.open_count)||0]));
  const least=Math.min(...pool.map(name=>counts.get(norm(name))||0));
  const tied=pool.filter(name=>(counts.get(norm(name))||0)===least);
  return tied[randomInt(tied.length)];
}

module.exports={assignSalesperson};
