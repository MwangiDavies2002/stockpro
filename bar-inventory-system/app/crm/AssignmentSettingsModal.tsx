'use client';

import {useEffect,useState} from 'react';
import type {FormEvent} from 'react';
import {toast} from 'sonner';
import {crmApi} from '../lib/api';

type AssignmentRule={city:string|null;source:string|null;salespeople:string[]};
type Salesperson={id:number;name:string;role:string};
type Settings={enabled:boolean;fallbackSalespeople:string[];rules:AssignmentRule[];followUpDelayMinutes:number;salespeople:Salesperson[]};
const field='w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-100';

export default function AssignmentSettingsModal({onClose}:{onClose:()=>void}){
  const [settings,setSettings]=useState<Settings>({enabled:false,fallbackSalespeople:[],rules:[],followUpDelayMinutes:1440,salespeople:[]});
  const [draft,setDraft]=useState({city:'',source:'',salespeople:[] as string[]});
  const [loading,setLoading]=useState(true);
  const [loadError,setLoadError]=useState(false);
  const [saving,setSaving]=useState(false);

  useEffect(()=>{crmApi.getAssignmentSettings().then(({data}:any)=>setSettings({enabled:Boolean(data.enabled),fallbackSalespeople:data.fallbackSalespeople||[],rules:data.rules||[],followUpDelayMinutes:Number(data.followUpDelayMinutes)||1440,salespeople:data.salespeople||[]})).catch((e:any)=>{setLoadError(true);toast.error(e?.response?.data?.message||'Could not load assignment rules');}).finally(()=>setLoading(false));},[]);

  function toggle(list:string[],name:string){return list.includes(name)?list.filter(item=>item!==name):[...list,name];}
  function addRule(){
    if(!draft.city.trim()&&!draft.source.trim()){toast.error('Choose a city or lead source for this rule');return;}
    if(!draft.salespeople.length){toast.error('Choose at least one salesperson for this rule');return;}
    setSettings(s=>({...s,rules:[...s.rules,{city:draft.city.trim()||null,source:draft.source.trim()||null,salespeople:draft.salespeople}]}));
    setDraft({city:'',source:'',salespeople:[]});
  }
  async function save(event:FormEvent){
    event.preventDefault();setSaving(true);
    try{await crmApi.saveAssignmentSettings({enabled:settings.enabled,fallbackSalespeople:settings.fallbackSalespeople,rules:settings.rules,followUpDelayMinutes:settings.followUpDelayMinutes});toast.success('CRM automation settings saved');onClose();}
    catch(e:any){toast.error(e?.response?.data?.message||'Could not save assignment settings');}
    finally{setSaving(false);}
  }
  function moveRule(index:number,offset:number){setSettings(s=>{const rules=[...s.rules];[rules[index],rules[index+offset]]=[rules[index+offset],rules[index]];return{...s,rules};});}

  return <div className="fixed inset-0 z-[86] flex items-center justify-center bg-slate-950/50 p-4"><section className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-xl bg-white shadow-2xl">
    <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b bg-white px-6 py-4"><div><h2 className="text-lg font-semibold">Automatic inquiry assignment</h2><p className="mt-1 text-sm text-slate-600">Route new inquiries to the least busy salesperson in the matching team.</p></div><button type="button" onClick={onClose} className="rounded border px-3 py-1.5 text-sm">Close</button></div>
    {loading?<p className="p-8 text-center text-sm text-slate-500">Loading assignment settings...</p>:loadError?<div className="p-8 text-center"><p className="text-sm text-slate-700">Assignment settings could not be loaded. Close this window and try again.</p><button type="button" onClick={onClose} className="mt-4 rounded-md border px-4 py-2 text-sm">Close</button></div>:<form onSubmit={save} className="space-y-5 p-6">
      <label className="flex items-start gap-3 rounded-lg border p-4"><input type="checkbox" className="mt-1" checked={settings.enabled} onChange={e=>setSettings({...settings,enabled:e.target.checked})}/><span><span className="block text-sm font-semibold">Enable automatic assignment</span><span className="mt-1 block text-xs leading-5 text-slate-500">Only new inquiries without a salesperson are assigned. Existing leads are not changed.</span></span></label>
      <section className="rounded-lg border p-4"><h3 className="font-semibold">Automatic first follow-up</h3><p className="mt-1 text-xs leading-5 text-slate-500">Applies to new Meta Lead Ads and WhatsApp Business inquiries. Existing follow-up dates are not overwritten.</p><label className="mt-3 block max-w-sm text-sm font-medium">Schedule the first follow-up<select className={field+' mt-1'} value={settings.followUpDelayMinutes} onChange={e=>setSettings({...settings,followUpDelayMinutes:Number(e.target.value)})}><option value={60}>In 1 hour</option><option value={1440}>In 1 day</option></select></label></section>
      <section><h3 className="font-semibold">Fallback team</h3><p className="mt-1 text-xs text-slate-500">Used when no city or source rule matches.</p><div className="mt-3 grid gap-2 sm:grid-cols-2">{settings.salespeople.map(person=><label key={person.id} className="flex items-center gap-2 rounded border px-3 py-2 text-sm"><input type="checkbox" checked={settings.fallbackSalespeople.includes(person.name)} onChange={()=>setSettings({...settings,fallbackSalespeople:toggle(settings.fallbackSalespeople,person.name)})}/>{person.name}<span className="ml-auto text-xs text-slate-400">{person.role}</span></label>)}</div>{!settings.salespeople.length&&<p className="mt-2 text-sm text-amber-700">Add active team members before configuring assignment.</p>}</section>
      <section className="rounded-lg border p-4"><h3 className="font-semibold">City and source rules</h3><p className="mt-1 text-xs leading-5 text-slate-500">Rules run from top to bottom. Leave one match field blank to match any value. City and source matches ignore letter case.</p><div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="text-sm font-medium">City / town<input className={field+' mt-1'} value={draft.city} onChange={e=>setDraft({...draft,city:e.target.value})} placeholder="e.g. Nairobi"/></label><label className="text-sm font-medium">Lead source<input className={field+' mt-1'} value={draft.source} onChange={e=>setDraft({...draft,source:e.target.value})} placeholder="e.g. Website or Referral"/></label></div><div className="mt-3 grid gap-2 sm:grid-cols-2">{settings.salespeople.map(person=><label key={person.id} className="flex items-center gap-2 rounded border px-3 py-2 text-sm"><input type="checkbox" checked={draft.salespeople.includes(person.name)} onChange={()=>setDraft({...draft,salespeople:toggle(draft.salespeople,person.name)})}/>{person.name}</label>)}</div><button type="button" onClick={addRule} className="mt-3 rounded-md border border-emerald-900 px-3 py-2 text-sm font-semibold text-emerald-900">Add rule</button>
        {settings.rules.length>0&&<ol className="mt-4 space-y-2">{settings.rules.map((rule,index)=><li key={index} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 p-3 text-sm"><span className="font-semibold">{index+1}.</span><span>{[rule.city&&'City: '+rule.city,rule.source&&'Source: '+rule.source].filter(Boolean).join(' · ')}</span><span className="text-slate-500">→ {rule.salespeople.join(', ')}</span><div className="ml-auto flex gap-1"><button type="button" disabled={index===0} onClick={()=>moveRule(index,-1)} className="rounded border px-2 py-1 text-xs disabled:opacity-40">Up</button><button type="button" disabled={index===settings.rules.length-1} onClick={()=>moveRule(index,1)} className="rounded border px-2 py-1 text-xs disabled:opacity-40">Down</button><button type="button" onClick={()=>setSettings(s=>({...s,rules:s.rules.filter((_,i)=>i!==index)}))} className="rounded border border-red-200 px-2 py-1 text-xs text-red-700">Remove</button></div></li>)}</ol>}
      </section>
      <p className="text-xs leading-5 text-slate-500">For each matching team, StockPro counts that team’s open inquiries and assigns the new one to a salesperson with the lowest workload. If a matching team has no active members, the fallback team is used.</p><div className="flex justify-end gap-2 border-t pt-4"><button type="button" onClick={onClose} className="rounded-md border px-4 py-2 text-sm">Cancel</button><button disabled={saving} className="rounded-md bg-emerald-900 px-5 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving?'Saving...':'Save rules'}</button></div>
    </form>}
  </section></div>;
}
