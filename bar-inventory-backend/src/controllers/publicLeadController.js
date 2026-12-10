const {query}=require('../config/db');
const {assignSalesperson}=require('../services/crmAssignment');

function clean(value,max){
  if(value===undefined||value===null)return '';
  if(typeof value!=='string')return null;
  const result=value.trim();
  return result.length<=max?result:null;
}

async function submit(req,res,next){
  try{
    const body=req.body||{};
    // Quietly accept bot submissions that fill the hidden honeypot.
    if(clean(body.website,200))return res.status(202).json({message:'Thanks. Your inquiry has been received.'});
    const businessId=Number(body.businessId);
    if(!Number.isSafeInteger(businessId)||businessId<1)return res.status(400).json({message:'This inquiry form is not configured correctly.'});
    const name=clean(body.name,150),company=clean(body.company,150),phone=clean(body.phone,30),email=clean(body.email,150),city=clean(body.city,100),needs=clean(body.message,2000);
    if([name,company,phone,email,city,needs].includes(null))return res.status(400).json({message:'Please check the length of the information entered.'});
    if(!name)return res.status(400).json({message:'Enter your name.'});
    if(!phone&&!email)return res.status(400).json({message:'Enter a phone number or email address so we can contact you.'});
    if(email&&!/^\S+@\S+\.\S+$/.test(email))return res.status(400).json({message:'Enter a valid email address.'});
    const business=await query('SELECT id FROM businesses WHERE id=?',[businessId]);
    if(!business.rows.length)return res.status(404).json({message:'This inquiry form is no longer available.'});
    const salesperson=await assignSalesperson(businessId,{city,source:'Website'});
    await query("INSERT INTO crm_leads (business_id,name,company,phone,email,city,needs,stage,source,source_detail,qualification_score,expected_revenue,win_chance,priority,salesperson,created_by) VALUES (?,?,?,?,?,?,?,'new_lead','Website','Public website form',0,0,10,'normal',?,NULL)",[businessId,name,company||null,phone||null,email||null,city||null,needs||null,salesperson]);
    res.status(201).json({message:'Thanks. Your inquiry has been sent.'});
  }catch(error){next(error);}
}

async function business(req,res,next){
  try{
    const id=Number(req.query.id);
    if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({message:'Invalid business.'});
    const rows=await query('SELECT name FROM businesses WHERE id=?',[id]);
    if(!rows.rows.length)return res.status(404).json({message:'Business not found.'});
    res.json({name:rows.rows[0].name});
  }catch(error){next(error);}
}

module.exports={submit,business};
