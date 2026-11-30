'use client';

import {useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import Cookies from 'js-cookie';
import {Boxes,Loader2} from 'lucide-react';
import {authApi} from '../lib/api';
import {ACTIVE_MODULE_KEY,Access,availableModules,MODULE_DETAILS,moduleHome} from '../lib/access';

export default function SelectModulePage(){
 const router=useRouter();
 const [access,setAccess]=useState<Access>();
 const [name,setName]=useState('');
 useEffect(()=>{if(!Cookies.get('token')){router.replace('/login');return;}authApi.me().then(({data})=>{if(data.access?.superadmin){router.replace('/superadmin');return;}setName(data.name||'');setAccess(data.access);}).catch(()=>{Cookies.remove('token');router.replace('/login');});},[router]);
 const modules=availableModules(access);
 function choose(module:string){sessionStorage.setItem(ACTIVE_MODULE_KEY,module);router.replace(moduleHome(module));}
 if(!access)return <main className="flex min-h-screen items-center justify-center gap-2 text-slate-600"><Loader2 className="h-5 w-5 animate-spin"/>Checking your available modules…</main>;
 return <main className="min-h-screen bg-slate-50 px-4 py-10"><section className="mx-auto max-w-5xl"><div className="mb-8 text-center"><div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-sm bg-brand text-white"><Boxes/></div><h1 className="text-3xl font-semibold text-slate-900">Choose a module</h1><p className="mt-2 text-slate-600">{name ? `Welcome, ${name}. ` : ''}Only modules included in your package and role are available.</p></div>{modules.length?<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{modules.map(module=>{const detail=MODULE_DETAILS[module];return <button key={module} type="button" onClick={()=>choose(module)} className="rounded-sm border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-brand hover:shadow"><h2 className="text-lg font-semibold text-slate-900">{detail.label}</h2><p className="mt-2 text-sm text-slate-600">{detail.description}</p><span className="mt-5 inline-block text-sm font-medium text-brand">Open module →</span></button>;})}</div>:<div className="rounded-sm border bg-white p-6 text-center text-slate-600">Your role does not currently have access to a module. Ask the business owner to update your role.</div>}</section></main>;
}
