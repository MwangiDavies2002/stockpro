const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
function key(envName='ETIMS_ENCRYPTION_KEY',fileName='integration.key',pathEnv='INTEGRATION_KEY_PATH',requireEnvInProduction=false){
  if(process.env[envName]){
    if(!/^[\da-f]{64}$/i.test(process.env[envName]))throw new Error(`${envName} must be 64 hexadecimal characters`);
    return Buffer.from(process.env[envName],'hex');
  }
  if(requireEnvInProduction&&process.env.NODE_ENV==='production')throw new Error(`${envName} must be configured in production`);
  const file=process.env[pathEnv]||path.join(__dirname,'../../.private',fileName);
  if(!fs.existsSync(file)){fs.mkdirSync(path.dirname(file),{recursive:true});try{fs.writeFileSync(file,crypto.randomBytes(32),{flag:'wx',mode:0o600});}catch(error){if(error.code!=='EEXIST')throw error;}}
  const value=fs.readFileSync(file);if(value.length!==32)throw new Error(`${file} must contain exactly 32 bytes`);return value;
}
function encryptValue(value,encryptionKey,version,aad){
  const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',encryptionKey,iv);
  if(aad)cipher.setAAD(Buffer.from(aad,'utf8'));
  const data=Buffer.concat([cipher.update(String(value),'utf8'),cipher.final()]);
  return `${version}:${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${data.toString('base64')}`;
}
function decryptValue(value,encryptionKey,version,aad){
  const parts=String(value).split(':');
  if(parts.length!==5||parts[0]!=='enc'||parts[1]!==version)throw new Error('Unsupported encrypted secret format');
  const decipher=crypto.createDecipheriv('aes-256-gcm',encryptionKey,Buffer.from(parts[2],'base64'));
  if(aad)decipher.setAAD(Buffer.from(aad,'utf8'));
  decipher.setAuthTag(Buffer.from(parts[3],'base64'));
  return Buffer.concat([decipher.update(Buffer.from(parts[4],'base64')),decipher.final()]).toString('utf8');
}
function encrypt(value){if(!value)return null;return encryptValue(value,key(),'enc:v1');}
function decrypt(value){if(!value)return null;if(!String(value).startsWith('enc:v1:'))return String(value);return decryptValue(value,key(),'v1');}
function mpesaAad(businessId){const id=Number(businessId);if(!Number.isInteger(id)||id<1)throw new Error('A valid business ID is required to encrypt M-Pesa credentials');return `mpesa-business:${id}:v1`;}
function encryptMpesa(value,businessId){if(!value)return null;return encryptValue(value,key('MPESA_ENCRYPTION_KEY','mpesa.key','MPESA_ENCRYPTION_KEY_PATH',true),'enc:v2',mpesaAad(businessId));}
function decryptMpesa(value,businessId){if(!value)return null;return decryptValue(value,key('MPESA_ENCRYPTION_KEY','mpesa.key','MPESA_ENCRYPTION_KEY_PATH',true),'v2',mpesaAad(businessId));}
module.exports={encrypt,decrypt,encryptMpesa,decryptMpesa};
