const {spawnSync}=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'../bar-inventory-system');
const result=spawnSync(process.execPath,[path.join(root,'node_modules/next/dist/bin/next'),'build'],{cwd:root,env:{...process.env,STOCKPRO_DESKTOP_BUILD:'1'},stdio:'inherit',windowsHide:true});
// Next 16 writes the static export into .next-desktop; the desktop shell serves bar-inventory-system/out.
if(result.status===0){
  const source=path.join(root,'.next-desktop');
  const target=path.join(root,'out');
  fs.rmSync(target,{recursive:true,force:true});
  fs.cpSync(source,target,{recursive:true});
}
process.exitCode=result.status??1;
