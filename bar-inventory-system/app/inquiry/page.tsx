'use client';

import {useEffect,useState} from 'react';
import type {FormEvent} from 'react';
import {CheckCircle2,Send} from 'lucide-react';
import {crmApi} from '../lib/api';

const input='w-full rounded-lg border border-slate-300 bg-white px-3.5 py-3 text-sm text-slate-900 outline-none transition focus:border-emerald-700 focus:ring-2 focus:ring-emerald-100';

export default function PublicInquiryPage(){
  const [businessId,setBusinessId]=useState<number|null>(null);
  const [businessName,setBusinessName]=useState('');
  const [form,setForm]=useState({name:'',company:'',phone:'',email:'',city:'',message:'',website:''});
  const [sending,setSending]=useState(false);
  const [sent,setSent]=useState(false);
  const [error,setError]=useState('');

  useEffect(()=>{
    const value=Number(new URLSearchParams(window.location.search).get('business'));
    if(Number.isSafeInteger(value)&&value>0){
      setBusinessId(value);
      crmApi.getPublicBusinessName(value).then(({data})=>setBusinessName(String(data.name||''))).catch(()=>{});
    }
  },[]);

  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setError('');
    if(!form.phone.trim()&&!form.email.trim()){setError('Add a phone number or email address so the business can contact you.');return;}
    if(!businessId){setError('This inquiry form link is not configured correctly. Please contact the business directly.');return;}
    setSending(true);
    try{await crmApi.submitWebsiteInquiry({businessId,...form});setSent(true);}
    catch(e:any){setError(e?.response?.data?.message||'We could not send your inquiry. Please try again.');}
    finally{setSending(false);}
  }

  return <main className="min-h-screen bg-slate-100 px-4 py-10 sm:py-16">
    <section className="mx-auto max-w-2xl overflow-hidden rounded-2xl bg-white shadow-xl shadow-slate-900/5">
      <div className="bg-emerald-950 px-6 py-8 text-white sm:px-9">
        <div className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-200">{businessName?`${businessName} inquiry`:'StockPro inquiry'}</div>
        <h1 className="mt-2 text-2xl font-semibold sm:text-3xl">How can we help?</h1>
        <p className="mt-2 max-w-xl text-sm leading-6 text-emerald-100">{businessName?`Tell ${businessName} a little about what you need. The team will get back to you.`:'Tell us a little about what you need. Our team will get back to you.'}</p>
      </div>
      {sent?<div role="status" className="px-6 py-14 text-center sm:px-9"><CheckCircle2 className="mx-auto text-emerald-700" size={44}/><h2 className="mt-4 text-xl font-semibold text-slate-900">Thank you for getting in touch</h2><p className="mt-2 text-sm text-slate-600">Your inquiry has been sent. The team will contact you soon.</p></div>:<form onSubmit={submit} className="space-y-5 p-6 sm:p-9">
        <div className="grid gap-5 sm:grid-cols-2">
          <label className="text-sm font-medium text-slate-700">Your name <span className="text-red-600">*</span><input required maxLength={150} autoComplete="name" className={`${input} mt-1.5`} value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label>
          <label className="text-sm font-medium text-slate-700">Company or business<input maxLength={150} autoComplete="organization" className={`${input} mt-1.5`} value={form.company} onChange={e=>setForm({...form,company:e.target.value})}/></label>
          <label className="text-sm font-medium text-slate-700">Phone number<input maxLength={30} type="tel" autoComplete="tel" className={`${input} mt-1.5`} value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})}/></label>
          <label className="text-sm font-medium text-slate-700">Email address<input maxLength={150} type="email" autoComplete="email" className={`${input} mt-1.5`} value={form.email} onChange={e=>setForm({...form,email:e.target.value})}/></label>
          <label className="text-sm font-medium text-slate-700 sm:col-span-2">Town or city<input maxLength={100} autoComplete="address-level2" className={`${input} mt-1.5`} value={form.city} onChange={e=>setForm({...form,city:e.target.value})}/></label>
          <label className="text-sm font-medium text-slate-700 sm:col-span-2">What would you like help with?<textarea rows={4} maxLength={2000} className={`${input} mt-1.5 resize-y`} value={form.message} onChange={e=>setForm({...form,message:e.target.value})}/></label>
        </div>
        <label aria-hidden="true" className="absolute -left-[10000px] h-px w-px overflow-hidden">Leave this field blank<input tabIndex={-1} autoComplete="off" value={form.website} onChange={e=>setForm({...form,website:e.target.value})}/></label>
        <p className="text-xs leading-5 text-slate-500">Please provide a phone number or email address so we can reply.</p>
        {error&&<p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
        <button disabled={sending||!businessId} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-900 px-5 py-3 font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"><Send size={16}/>{sending?'Sending...':'Send inquiry'}</button>
      </form>}
      <div className="border-t border-slate-100 px-6 py-4 text-center text-xs text-slate-400">Powered by StockPro</div>
    </section>
  </main>;
}
