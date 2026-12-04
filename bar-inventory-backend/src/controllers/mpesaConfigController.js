const {query}=require('../config/db');
const {getBusinessId}=require('../utils/tenant');
const {encryptMpesa,decryptMpesa}=require('../utils/secrets');
const {getCallbackUrl}=require('../services/mpesa');

function assertAdmin(req){
  if(req.user?.supportSession||!req.user?.is_owner&&req.user?.role!=='admin')throw Object.assign(new Error('Only the business owner or an administrator can manage M-Pesa credentials'),{status:403});
}
function publicConfig(row){
  return{
    enabled:Boolean(row?.enabled),
    environment:row?.environment||'sandbox',
    consumerKeyConfigured:Boolean(row?.consumer_key_encrypted),
    consumerSecretConfigured:Boolean(row?.consumer_secret_encrypted),
    shortcodeConfigured:Boolean(row?.shortcode_encrypted),
    passkeyConfigured:Boolean(row?.passkey_encrypted),
    callbackConfigured:Boolean(process.env.MPESA_CALLBACK_URL),
    encryptionKeyConfigured:/^[\da-f]{64}$/i.test(process.env.MPESA_ENCRYPTION_KEY||''),
    updatedAt:row?.updated_at||null,
  };
}
function readInput(body,key,maxLength,pattern){
  if(body[key]===undefined)return null;
  if(typeof body[key]!=='string')throw Object.assign(new Error(`Invalid ${key} value`),{status:400});
  const value=body[key].trim();
  if(value.length>maxLength||value&&pattern&&!pattern.test(value))throw Object.assign(new Error(`Invalid ${key} value`),{status:400});
  return value||null;
}
async function getConfig(req,res,next){
  try{
    assertAdmin(req);
    const {rows}=await query('SELECT consumer_key_encrypted,consumer_secret_encrypted,shortcode_encrypted,passkey_encrypted,environment,enabled,updated_at FROM mpesa_integration_configs WHERE business_id=?',[getBusinessId(req)]);
    res.json(publicConfig(rows[0]));
  }catch(error){next(error);}
}
async function saveConfig(req,res,next){
  try{
    assertAdmin(req);
    const businessId=getBusinessId(req),body=req.body||{};
    const values={
      consumerKey:readInput(body,'consumerKey',500),
      consumerSecret:readInput(body,'consumerSecret',500),
      shortcode:readInput(body,'shortcode',20,/^\d+$/),
      passkey:readInput(body,'passkey',500),
    };
    const environment=body.environment===undefined?null:body.environment;
    if(environment!==null&&!['sandbox','production'].includes(environment))return res.status(400).json({message:'Choose sandbox or production for the M-Pesa environment'});
    if(body.enabled!==undefined&&typeof body.enabled!=='boolean')return res.status(400).json({message:'M-Pesa enabled must be true or false'});
    const {rows:previousRows}=await query('SELECT * FROM mpesa_integration_configs WHERE business_id=?',[businessId]);
    const previous=previousRows[0];
    const nextEnvironment=environment||previous?.environment||'sandbox';
    const enabled=body.enabled===undefined?Boolean(previous?.enabled):body.enabled;
    const encryptedNames={
      consumerKey:'consumer_key_encrypted',
      consumerSecret:'consumer_secret_encrypted',
      shortcode:'shortcode_encrypted',
      passkey:'passkey_encrypted',
    };
    let credentialsChanged=nextEnvironment!==(previous?.environment||'sandbox')||enabled!==Boolean(previous?.enabled);
    for(const [name,column] of Object.entries(encryptedNames)){
      if(values[name]){
        const oldValue=previous?.[column]?decryptMpesa(previous[column],businessId):null;
        if(values[name]!==oldValue)credentialsChanged=true;
      }
    }
    if(credentialsChanged&&previous){
      const {rows:pendingRows}=await query("SELECT COUNT(*) AS pendingCount FROM mpesa_payments WHERE business_id=? AND status='pending'",[businessId]);
      if(Number(pendingRows[0]?.pendingCount)>0)return res.status(409).json({message:'Resolve pending M-Pesa payments before changing or disabling these credentials'});
    }
    const encrypted={};
    for(const [name,column] of Object.entries(encryptedNames)){
      encrypted[column]=values[name]?encryptMpesa(values[name],businessId):previous?.[column]||null;
    }
    if(enabled&&Object.values(encrypted).some(value=>!value))return res.status(400).json({message:'Enter all four M-Pesa credentials before enabling the integration'});
    if(enabled)try{getCallbackUrl();}catch(error){return res.status(400).json({message:error.message});}
    await query(
      `INSERT INTO mpesa_integration_configs
       (business_id,consumer_key_encrypted,consumer_secret_encrypted,shortcode_encrypted,passkey_encrypted,environment,enabled,updated_by)
       VALUES (?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE consumer_key_encrypted=VALUES(consumer_key_encrypted),
       consumer_secret_encrypted=VALUES(consumer_secret_encrypted),shortcode_encrypted=VALUES(shortcode_encrypted),
       passkey_encrypted=VALUES(passkey_encrypted),environment=VALUES(environment),enabled=VALUES(enabled),
       updated_by=VALUES(updated_by),updated_at=CURRENT_TIMESTAMP`,
      [businessId,encrypted.consumer_key_encrypted,encrypted.consumer_secret_encrypted,encrypted.shortcode_encrypted,encrypted.passkey_encrypted,nextEnvironment,enabled?1:0,req.user.id]
    );
    const {rows}=await query('SELECT consumer_key_encrypted,consumer_secret_encrypted,shortcode_encrypted,passkey_encrypted,environment,enabled,updated_at FROM mpesa_integration_configs WHERE business_id=?',[businessId]);
    res.json({message:'M-Pesa settings saved',config:publicConfig(rows[0])});
  }catch(error){next(error);}
}
async function deleteConfig(req,res,next){
  try{
    assertAdmin(req);
    const businessId=getBusinessId(req);
    const {rows}=await query("SELECT COUNT(*) AS pendingCount FROM mpesa_payments WHERE business_id=? AND status='pending'",[businessId]);
    if(Number(rows[0]?.pendingCount)>0)return res.status(409).json({message:'Resolve pending M-Pesa payments before removing these credentials'});
    await query('DELETE FROM mpesa_integration_configs WHERE business_id=?',[businessId]);
    res.json({message:'M-Pesa credentials removed',config:publicConfig(null)});
  }catch(error){next(error);}
}

module.exports={getConfig,saveConfig,deleteConfig,publicConfig};
