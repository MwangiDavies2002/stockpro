const axios=require('axios');
const {query}=require('../config/db');
const {decryptMpesa}=require('../utils/secrets');
function unavailable(message='M-Pesa credentials are not configured for this business'){return Object.assign(new Error(message),{status:503});}
function credentialsFromRow(row,businessId,requireEnabled=true){
  if(!row||requireEnabled&&!row.enabled)throw unavailable();
  const credentials={
    consumerKey:row.consumer_key_encrypted&&decryptMpesa(row.consumer_key_encrypted,businessId),
    consumerSecret:row.consumer_secret_encrypted&&decryptMpesa(row.consumer_secret_encrypted,businessId),
    shortcode:row.shortcode_encrypted&&decryptMpesa(row.shortcode_encrypted,businessId),
    passkey:row.passkey_encrypted&&decryptMpesa(row.passkey_encrypted,businessId),
    environment:row.environment,
  };
  if(!credentials.consumerKey||!credentials.consumerSecret||!credentials.shortcode||!credentials.passkey)throw unavailable();
  if(!['sandbox','production'].includes(credentials.environment))throw unavailable('M-Pesa environment is invalid for this business');
  return credentials;
}
async function configuration(businessId,requireEnabled=true){
  const id=Number(businessId);if(!Number.isInteger(id)||id<1)throw unavailable();
  const {rows}=await query('SELECT consumer_key_encrypted,consumer_secret_encrypted,shortcode_encrypted,passkey_encrypted,environment,enabled FROM mpesa_integration_configs WHERE business_id=?',[id]);
  const credentials=credentialsFromRow(rows[0],id,requireEnabled);
  return{...credentials,base:credentials.environment==='production'?'https://api.safaricom.co.ke':'https://sandbox.safaricom.co.ke'};
}
function normalizeKenyanPhone(value){const compact=String(value??'').trim().replace(/[\s()-]/g,'').replace(/^\+/,'');const phone=compact.startsWith('0')?`254${compact.slice(1)}`:compact;return/^254[17]\d{8}$/.test(phone)?phone:null;}
function getCallbackUrl(){
  const raw=process.env.MPESA_CALLBACK_URL;
  if(!raw)throw unavailable('Configure MPESA_CALLBACK_URL in the backend environment');
  let url;try{url=new URL(raw);}catch{throw unavailable('MPESA_CALLBACK_URL must be an absolute HTTPS URL');}
  const localHttp=process.env.NODE_ENV!=='production'&&url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname);
  if(url.username||url.password||url.protocol!=='https:'&&!localHttp)throw unavailable('MPESA_CALLBACK_URL must use HTTPS');
  return url.toString();
}
async function accessToken(config){const {data}=await axios.get(`${config.base}/oauth/v1/generate?grant_type=client_credentials`,{auth:{username:config.consumerKey,password:config.consumerSecret},timeout:15000});return data.access_token;}
function signing(shortcode,passkey){const timestamp=new Date().toISOString().replace(/[-T:.Z]/g,'').slice(0,14);return{BusinessShortCode:shortcode,Timestamp:timestamp,Password:Buffer.from(shortcode+passkey+timestamp).toString('base64')};}
async function initiate({businessId,phone,amount,reference}){const config=await configuration(businessId),callbackUrl=getCallbackUrl();const token=await accessToken(config);const{data}=await axios.post(`${config.base}/mpesa/stkpush/v1/processrequest`,{...signing(config.shortcode,config.passkey),TransactionType:'CustomerPayBillOnline',Amount:amount,PartyA:phone,PartyB:config.shortcode,PhoneNumber:phone,CallBackURL:callbackUrl,AccountReference:reference,TransactionDesc:'StockPro payment'},{headers:{Authorization:`Bearer ${token}`},timeout:20000});if(String(data.ResponseCode)!=='0'||!data.CheckoutRequestID)throw Object.assign(new Error('M-Pesa did not accept the payment request'),{status:502});return data;}
async function verify(checkout,businessId){const config=await configuration(businessId,false);const token=await accessToken(config);const{data}=await axios.post(`${config.base}/mpesa/stkpushquery/v1/query`,{...signing(config.shortcode,config.passkey),CheckoutRequestID:checkout},{headers:{Authorization:`Bearer ${token}`},timeout:20000});return data;}
module.exports={initiate,verify,configuration,credentialsFromRow,normalizeKenyanPhone,getCallbackUrl};
