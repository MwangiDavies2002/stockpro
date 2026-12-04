require('dotenv').config({path:require('node:path').join(__dirname,'.env')});
const {query,db}=require('./src/config/db');
(async()=>{
  const keys=['MPESA_ENCRYPTION_KEY','MPESA_CALLBACK_URL','ETIMS_ENCRYPTION_KEY'];
  const {rows:mpesaRows}=await query("SELECT COUNT(*) AS configuredBusinesses FROM mpesa_integration_configs WHERE enabled=TRUE AND consumer_key_encrypted IS NOT NULL AND consumer_secret_encrypted IS NOT NULL AND shortcode_encrypted IS NOT NULL AND passkey_encrypted IS NOT NULL");
  console.log(JSON.stringify({environment:keys.map(key=>({key,configured:!!process.env[key]})),mpesa:{configuredBusinesses:Number(mpesaRows[0]?.configuredBusinesses||0)},storage:'M-Pesa credentials are encrypted per business in mpesa_integration_configs; eTIMS settings are stored in businesses.etims_* columns.'}));
  const {rows}=await query('SELECT id,kra_pin,etims_enabled,etims_api_url,etims_username,etims_password_encrypted,etims_device_serial FROM businesses');
  console.log(JSON.stringify(rows.map(row=>({businessId:row.id,enabled:!!row.etims_enabled,hasKraPin:!!row.kra_pin,hasApiUrl:!!row.etims_api_url,hasUsername:!!row.etims_username,hasSecret:!!row.etims_password_encrypted,hasDeviceSerial:!!row.etims_device_serial}))));
})().catch(error=>{console.error(error.message);process.exitCode=1;}).finally(()=>db.end());
