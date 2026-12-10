'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Cookies from 'js-cookie';
import { Check, Copy, ExternalLink, RefreshCw, Save, Send, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import Navbar from '../components/Navbar';
import { authApi, integrationsApi, mpesaApi } from '../lib/api';
import MpesaSettings from './MpesaSettings';

type MetaConfig = {
  appId: string;
  pageId: string;
  graphApiVersion: string;
  enabled: boolean;
  appSecretConfigured: boolean;
  pageAccessTokenConfigured: boolean;
  verifyTokenConfigured: boolean;
  webhookUrl: string;
  updatedAt: string | null;
};

type MetaEvent = { id: number; event_id: string; status: string; attempts: number; last_error: string | null; lead_id: number | null; received_at: string; processed_at: string | null };
type WhatsAppConfig = { phoneNumberId:string; enabled:boolean; appSecretConfigured:boolean; verifyTokenConfigured:boolean; accessTokenConfigured?:boolean; digestEnabled?:boolean; digestPhone?:string; lastDigestSentOn?:string|null; webhookUrl:string; updatedAt:string|null };
type WhatsAppEvent = MetaEvent;
type MpesaConfig = { enabled: boolean; environment: 'sandbox' | 'production'; shortcodeConfigured: boolean; updatedAt: string | null };
type MpesaLog = { id: number; direction: string; kind: string; status_code: number | null; created_at: string };

const field = 'mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-100';

export default function ApiCenterPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [subscribing, setSubscribing] = useState(false);
  const [savingWhatsApp, setSavingWhatsApp] = useState(false);
  const [sendingTestDigest, setSendingTestDigest] = useState(false);
  const [authorized, setAuthorized] = useState(false);
  const [view, setView] = useState<'home' | 'mpesa'>('home');
  const [config, setConfig] = useState<MetaConfig | null>(null);
  const [events, setEvents] = useState<MetaEvent[]>([]);
  const [whatsAppConfig, setWhatsAppConfig] = useState<WhatsAppConfig|null>(null);
  const [whatsAppEvents, setWhatsAppEvents] = useState<WhatsAppEvent[]>([]);
  const [mpesaConfig, setMpesaConfig] = useState<MpesaConfig | null>(null);
  const [mpesaLogs, setMpesaLogs] = useState<MpesaLog[]>([]);
  const [draft, setDraft] = useState({ appId: '', pageId: '', graphApiVersion: 'v23.0', appSecret: '', pageAccessToken: '', verifyToken: '', enabled: false });
  const [whatsAppDraft, setWhatsAppDraft] = useState({ phoneNumberId:'',appSecret:'',verifyToken:'',accessToken:'',enabled:false,digestEnabled:false,digestPhone:'' });

  useEffect(() => {
    if (!Cookies.get('token')) {
      router.push('/login');
      return;
    }
    authApi.me().then(async response => {
      const currentUser = response.data;
      if (!currentUser.is_owner && currentUser.role !== 'admin') {
        toast.error('Only the business owner or an administrator can manage integrations');
        router.push('/');
        return;
      }
      setAuthorized(true);
      try {
        const result = await integrationsApi.getMetaConfig();
        const next = result.data as MetaConfig;
        setConfig(next);
        setDraft({
          appId: next.appId,
          pageId: next.pageId,
          graphApiVersion: next.graphApiVersion,
          appSecret: '',
          pageAccessToken: '',
          verifyToken: '',
          enabled: next.enabled,
        });
        const eventResult = await integrationsApi.getMetaEvents();
        setEvents(eventResult.data);
        const whatsAppResult = await integrationsApi.getWhatsAppConfig();
        const whatsAppNext = whatsAppResult.data as WhatsAppConfig;
        setWhatsAppConfig(whatsAppNext);
        setWhatsAppDraft({phoneNumberId:whatsAppNext.phoneNumberId,appSecret:'',verifyToken:'',accessToken:'',enabled:whatsAppNext.enabled,digestEnabled:Boolean(whatsAppNext.digestEnabled),digestPhone:whatsAppNext.digestPhone||''});
        const whatsAppEventResult = await integrationsApi.getWhatsAppEvents();
        setWhatsAppEvents(whatsAppEventResult.data);
        await loadMpesaOverview();
      } catch (error: any) {
        toast.error(error?.response?.data?.message || 'Could not load API Center settings');
      } finally {
        setLoading(false);
      }
    }).catch(() => {
      Cookies.remove('token');
      router.push('/login');
    });
  }, [router]);

  async function loadMpesaOverview() {
    try {
      const [configResult, logsResult] = await Promise.all([mpesaApi.getConfig(), mpesaApi.getLogs()]);
      setMpesaConfig(configResult.data as MpesaConfig);
      setMpesaLogs(logsResult.data as MpesaLog[]);
    } catch (error: any) {
      console.error('M-Pesa overview failed to load', error?.response?.data || error);
    }
  }

  function patch<K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) {
    setDraft(current => ({ ...current, [key]: value }));
  }

  function patchWhatsApp<K extends keyof typeof whatsAppDraft>(key:K,value:(typeof whatsAppDraft)[K]){
    setWhatsAppDraft(current=>({...current,[key]:value}));
  }

  async function save() {
    setSaving(true);
    try {
      const response = await integrationsApi.saveMetaConfig(draft);
      setConfig(response.data.config);
      setDraft(current => ({ ...current, appSecret: '', pageAccessToken: '', verifyToken: '' }));
      toast.success(response.data.message);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Could not save Meta settings');
    } finally {
      setSaving(false);
    }
  }

  async function saveWhatsApp(){
    setSavingWhatsApp(true);
    try{
      const response=await integrationsApi.saveWhatsAppConfig(whatsAppDraft);
      setWhatsAppConfig(response.data.config);
      setWhatsAppDraft(current=>({...current,appSecret:'',verifyToken:'',accessToken:''}));
      toast.success(response.data.message);
    }catch(error:any){toast.error(error?.response?.data?.message||'Could not save WhatsApp settings');}
    finally{setSavingWhatsApp(false);}
  }

  async function sendTestDigest(){
    setSendingTestDigest(true);
    try{
      const response=await integrationsApi.sendWhatsAppDigestTest();
      toast.success(response.data.message||'Test digest sent');
      const refreshed=await integrationsApi.getWhatsAppConfig();
      setWhatsAppConfig(refreshed.data as WhatsAppConfig);
    }catch(error:any){toast.error(error?.response?.data?.message||'Could not send the test digest');}
    finally{setSendingTestDigest(false);}
  }

  async function generateVerifyToken() {
    try {
      const response = await integrationsApi.generateMetaVerifyToken();
      patch('verifyToken', response.data.verifyToken);
      toast.success('New verification token generated. Save it to activate it.');
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Could not generate a verification token');
    }
  }

  async function testConnection() {
    setTesting(true);
    try {
      const response = await integrationsApi.testMetaConfig();
      toast.success(`Connected to Meta Page: ${response.data.page.name || response.data.page.id}`);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Meta connection test failed');
    } finally {
      setTesting(false);
    }
  }

  async function subscribePage() {
    setSubscribing(true);
    try {
      const response = await integrationsApi.subscribeMetaPage();
      toast.success(response.data.message);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Could not subscribe the Facebook Page to lead events');
    } finally {
      setSubscribing(false);
    }
  }

  async function refreshEvents() {
    try {
      const response = await integrationsApi.getMetaEvents();
      setEvents(response.data);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Could not refresh Meta events');
    }
  }

  async function refreshWhatsAppEvents(){
    try{const response=await integrationsApi.getWhatsAppEvents();setWhatsAppEvents(response.data);}
    catch(error:any){toast.error(error?.response?.data?.message||'Could not refresh WhatsApp events');}
  }

  async function generateWhatsAppVerifyToken(){
    try{const response=await integrationsApi.generateMetaVerifyToken();patchWhatsApp('verifyToken',response.data.verifyToken);toast.success('New verification token generated. Save it to activate it.');}
    catch(error:any){toast.error(error?.response?.data?.message||'Could not generate a verification token');}
  }

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copied`);
    } catch {
      toast.error(`Could not copy ${label.toLowerCase()}`);
    }
  }

  if (loading || !authorized) return <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">Loading API Center...</div>;

  if (view === 'mpesa') return (
    <div className="min-h-screen bg-slate-50 md:pl-60">
      <Navbar />
      <main className="mx-auto max-w-6xl p-4 sm:p-6">
        <MpesaSettings onBack={() => { setView('home'); void loadMpesaOverview(); }} />
      </main>
    </div>
  );

  const connectedCount = [mpesaConfig?.enabled, config?.enabled, whatsAppConfig?.enabled].filter(Boolean).length;
  const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
  const calls24h = mpesaLogs.filter(log => new Date(log.created_at).getTime() >= dayAgo);
  const failed24h = calls24h.filter(log => log.status_code === null || log.status_code >= 400).length;
  const mpesaLive = mpesaConfig?.environment === 'production';

  return <div className="min-h-screen bg-slate-50 md:pl-60">
    <Navbar />
    <main className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
      <header className="border-b-[3px] border-emerald-800 pb-4">
        <h1 className="text-2xl font-semibold text-slate-950">API Center</h1>
        <p className="mt-1 text-sm text-slate-600">Connect your own M-Pesa, card, eTIMS and messaging accounts. Credentials are encrypted and only used for your shop.</p>
      </header>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { value: connectedCount, label: 'Connected' },
          { value: calls24h.length, label: 'Calls in the last 24h' },
          { value: failed24h, label: 'Failed calls (24h)' },
          { value: 0, label: 'Active API keys' },
        ].map(stat => (
          <div key={stat.label} className="rounded-xl border-l-4 border-[#aa2620] border-y border-r border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-2xl font-semibold text-slate-950">{stat.value}</div>
            <div className="mt-1 text-sm text-slate-600">{stat.label}</div>
          </div>
        ))}
      </div>
      <section>
        <h2 className="font-semibold text-slate-900">Mobile money</h2>
        <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 p-5">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold text-slate-950">M-Pesa (Safaricom Daraja)</h3>
                {mpesaConfig?.enabled && <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-800">connected</span>}
                {mpesaConfig?.enabled && <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">{mpesaLive ? 'live' : 'sandbox'}</span>}
              </div>
              <p className="mt-1 text-sm leading-6 text-slate-600">STK Push (Lipa na M-Pesa Online), payment callbacks, status query and automatic matching to customers.</p>
              {mpesaConfig?.enabled ? (
                <p className="mt-1 truncate text-sm text-slate-500">Last checked {mpesaConfig.updatedAt ? new Date(mpesaConfig.updatedAt).toLocaleString() : 'never'} - Connected to Safaricom {mpesaLive ? 'production' : 'sandbox'}. Payment results come back on a secret callback address.</p>
              ) : (
                <p className="mt-1 text-sm text-slate-500">Not connected yet. Add your Daraja credentials to enable STK Push payments.</p>
              )}
            </div>
            <button type="button" onClick={() => setView('mpesa')} className="inline-flex shrink-0 items-center gap-2 rounded-md bg-[#aa2620] px-4 py-2.5 text-sm font-semibold text-white">→ Manage</button>
          </div>
          <div className="flex flex-wrap items-start justify-between gap-3 p-5">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold text-slate-950">Airtel Money</h3>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">Coming soon</span>
              </div>
              <p className="mt-1 text-sm leading-6 text-slate-600">Collections and disbursements via Airtel Africa Open API.</p>
            </div>
            <span className="shrink-0 text-sm text-slate-500">On the roadmap</span>
          </div>
        </div>
      </section>
      <section>
        <h2 className="font-semibold text-slate-900">Card &amp; wallets</h2>
        <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 p-5">
            <div>
              <h3 className="font-semibold text-slate-950">Card payments via Pesapal</h3>
              <p className="mt-1 text-sm leading-6 text-slate-600">Visa, Mastercard, M-Pesa and Airtel Money checkout pages with instant payment notifications (IPN).</p>
            </div>
            <button type="button" onClick={() => toast.info('Pesapal is on the roadmap')} className="inline-flex shrink-0 items-center gap-2 rounded-md bg-[#aa2620] px-4 py-2.5 text-sm font-semibold text-white">🔗 Connect</button>
          </div>
          <div className="flex flex-wrap items-start justify-between gap-3 p-5">
            <div>
              <h3 className="font-semibold text-slate-950">Card payments via Flutterwave</h3>
              <p className="mt-1 text-sm leading-6 text-slate-600">Visa and Mastercard payment links across Africa, plus mobile money in supported markets.</p>
            </div>
            <button type="button" onClick={() => toast.info('Flutterwave is on the roadmap')} className="inline-flex shrink-0 items-center gap-2 rounded-md bg-[#aa2620] px-4 py-2.5 text-sm font-semibold text-white">🔗 Connect</button>
          </div>
        </div>
      </section>
      <section>
        <h2 className="font-semibold text-slate-900">Messaging &amp; leads</h2>
      </section>
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Meta Lead Ads</h2>
            <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">Facebook and Instagram Instant Forms both send Page leadgen events. Configure your Meta app and Page once; accepted leads are deduplicated and routed through CRM assignment.</p>
          </div>
          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${config?.enabled ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>{config?.enabled ? 'Enabled' : 'Disabled'}</span>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium">Meta App ID<input className={field} inputMode="numeric" value={draft.appId} onChange={event => patch('appId', event.target.value)} autoComplete="off"/></label>
          <label className="text-sm font-medium">Facebook Page ID<input className={field} inputMode="numeric" value={draft.pageId} onChange={event => patch('pageId', event.target.value)} autoComplete="off"/></label>
          <label className="text-sm font-medium">Graph API version<input className={field} value={draft.graphApiVersion} onChange={event => patch('graphApiVersion', event.target.value)} placeholder="v23.0"/></label>
          <label className="flex items-center gap-3 self-end rounded-md border border-slate-200 p-3 text-sm font-medium"><input type="checkbox" checked={draft.enabled} onChange={event => patch('enabled', event.target.checked)}/> Enable incoming Meta leads</label>
          <label className="text-sm font-medium sm:col-span-2">Meta App Secret
            <input className={field} type="password" value={draft.appSecret} onChange={event => patch('appSecret', event.target.value)} autoComplete="new-password" placeholder={config?.appSecretConfigured ? 'Saved securely — leave blank to keep current value' : 'Paste the App Secret'}/>
            <span className="mt-1 block text-xs font-normal text-slate-500">{config?.appSecretConfigured ? 'A secret is saved; it is never returned to this page.' : 'Used to verify Meta webhook signatures.'}</span>
          </label>
          <label className="text-sm font-medium sm:col-span-2">Page Access Token
            <input className={field} type="password" value={draft.pageAccessToken} onChange={event => patch('pageAccessToken', event.target.value)} autoComplete="new-password" placeholder={config?.pageAccessTokenConfigured ? 'Saved securely — leave blank to keep current value' : 'Paste a Page token with leads_retrieval permission'}/>
            <span className="mt-1 block text-xs font-normal text-slate-500">{config?.pageAccessTokenConfigured ? 'A token is saved; it is never returned to this page.' : 'Use a properly provisioned token and monitor its expiration.'}</span>
          </label>
          <label className="text-sm font-medium sm:col-span-2">Webhook Verify Token
            <div className="flex gap-2"><input className={field} type="text" value={draft.verifyToken} onChange={event => patch('verifyToken', event.target.value)} autoComplete="new-password" placeholder={config?.verifyTokenConfigured ? 'Saved securely — leave blank to keep current value' : 'Generate or enter a random verification token'}/><button type="button" onClick={()=>void generateVerifyToken()} className="mt-1 shrink-0 rounded-md border border-slate-300 px-3 text-sm font-medium hover:bg-slate-50">Generate</button><button type="button" disabled={!draft.verifyToken} onClick={()=>void copy(draft.verifyToken,'Verify token')} className="mt-1 shrink-0 rounded-md border border-slate-300 px-3 text-sm font-medium hover:bg-slate-50 disabled:opacity-50">Copy</button></div>
            <span className="mt-1 block text-xs font-normal text-slate-500">Enter the same value in Meta Developer Dashboard when verifying the callback URL.</span>
          </label>
        </div>

        <div className="mt-5 rounded-lg border border-blue-200 bg-blue-50 p-4">
          <h3 className="font-semibold text-blue-950">Webhook setup</h3>
          <p className="mt-1 text-sm text-blue-900">Add this callback URL in your Meta app’s Webhooks product, subscribe to the Page object and the <code>leadgen</code> field, then verify the callback with the saved token.</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded bg-white px-3 py-2 text-xs text-slate-800">{config?.webhookUrl || 'Save settings to get the callback URL'}</code>
            <button type="button" disabled={!config?.webhookUrl} onClick={()=>void copy(config?.webhookUrl||'','Webhook URL')} className="inline-flex items-center gap-2 rounded-md border border-blue-300 bg-white px-3 py-2 text-sm font-medium disabled:opacity-50"><Copy size={14}/>Copy URL</button>
            <a href="https://developers.facebook.com/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-blue-800 hover:underline">Meta Developers<ExternalLink size={13}/></a>
          </div>
          <p className="mt-2 text-xs text-blue-900">Your API server must be publicly reachable over HTTPS. Configure <code>PUBLIC_API_URL</code> to the public API origin if it differs from the request host.</p>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button type="button" disabled={saving} onClick={()=>void save()} className="inline-flex items-center gap-2 rounded-md bg-emerald-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><Save size={15}/>{saving?'Saving...':'Save settings'}</button>
          <button type="button" disabled={testing||!config?.pageAccessTokenConfigured} onClick={()=>void testConnection()} className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 disabled:opacity-50"><RefreshCw size={15} className={testing?'animate-spin':''}/>{testing?'Testing...':'Test Page connection'}</button>
          <button type="button" disabled={subscribing||!config?.pageAccessTokenConfigured} onClick={()=>void subscribePage()} className="rounded-md border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 disabled:opacity-50">{subscribing?'Subscribing...':'Subscribe Page to leadgen'}</button>
          {config?.updatedAt&&<span className="inline-flex items-center gap-1 text-xs text-slate-500"><Check size={13}/>Saved {new Date(config.updatedAt).toLocaleString()}</span>}
        </div>
        <p className="mt-4 flex items-start gap-2 text-xs leading-5 text-slate-500"><ShieldCheck size={15} className="mt-0.5 shrink-0"/>Meta secrets are encrypted before database storage and never returned by the configuration API. Webhook events are persisted for retry, and duplicate Meta lead IDs are ignored.</p>
      </section>
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">WhatsApp Business leads</h2><p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">Receive inbound WhatsApp Business Platform messages as CRM inquiries. The first message creates a lead; later messages from the same number are added to that lead’s activity history.</p></div><span className={`rounded-full px-3 py-1 text-xs font-semibold ${whatsAppConfig?.enabled?'bg-emerald-100 text-emerald-800':'bg-slate-100 text-slate-600'}`}>{whatsAppConfig?.enabled?'Enabled':'Disabled'}</span></div>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium">WhatsApp Business phone number ID<input className={field} inputMode="numeric" value={whatsAppDraft.phoneNumberId} onChange={event=>patchWhatsApp('phoneNumberId',event.target.value)} placeholder="Numeric ID from WhatsApp Manager"/></label>
          <label className="flex items-center gap-3 self-end rounded-md border border-slate-200 p-3 text-sm font-medium"><input type="checkbox" checked={whatsAppDraft.enabled} onChange={event=>patchWhatsApp('enabled',event.target.checked)}/> Enable incoming WhatsApp leads</label>
          <label className="text-sm font-medium sm:col-span-2">WhatsApp access token<input className={field} type="password" value={whatsAppDraft.accessToken} onChange={event=>patchWhatsApp('accessToken',event.target.value)} autoComplete="new-password" placeholder={whatsAppConfig?.accessTokenConfigured?'Saved securely — leave blank to keep current value':'Paste the WhatsApp access token'}/><span className="mt-1 block text-xs font-normal text-slate-500">Permanent token from Meta for Business with whatsapp_business_messaging permission; used to send the daily follow-up digest; stored encrypted.</span></label>
          <label className="text-sm font-medium sm:col-span-2">Meta App Secret<input className={field} type="password" value={whatsAppDraft.appSecret} onChange={event=>patchWhatsApp('appSecret',event.target.value)} autoComplete="new-password" placeholder={whatsAppConfig?.appSecretConfigured?'Saved securely — leave blank to keep current value':'Paste the Meta App Secret'}/><span className="mt-1 block text-xs font-normal text-slate-500">Used to verify WhatsApp webhook signatures; stored encrypted.</span></label>
          <label className="text-sm font-medium sm:col-span-2">WhatsApp webhook verify token<div className="flex gap-2"><input className={field} type="password" value={whatsAppDraft.verifyToken} onChange={event=>patchWhatsApp('verifyToken',event.target.value)} autoComplete="new-password" placeholder={whatsAppConfig?.verifyTokenConfigured?'Saved securely — leave blank to keep current value':'Generate or enter a random verification token'}/><button type="button" onClick={()=>void generateWhatsAppVerifyToken()} className="mt-1 shrink-0 rounded-md border border-slate-300 px-3 text-sm font-medium hover:bg-slate-50">Generate</button><button type="button" disabled={!whatsAppDraft.verifyToken} onClick={()=>void copy(whatsAppDraft.verifyToken,'WhatsApp verify token')} className="mt-1 shrink-0 rounded-md border border-slate-300 px-3 text-sm font-medium disabled:opacity-50">Copy</button></div></label>
          <label className="flex items-center gap-3 self-end rounded-md border border-slate-200 p-3 text-sm font-medium"><input type="checkbox" checked={whatsAppDraft.digestEnabled} onChange={event=>patchWhatsApp('digestEnabled',event.target.checked)}/> Send WhatsApp follow-up digest every day at 9pm</label>
          <label className="text-sm font-medium">Send digest to (WhatsApp number)<input className={field} inputMode="tel" value={whatsAppDraft.digestPhone} onChange={event=>patchWhatsApp('digestPhone',event.target.value)} placeholder={whatsAppConfig?.digestPhone?'Saved — leave blank to keep current value':'e.g. 0712345678 (blank = owner account phone)'}/><span className="mt-1 block text-xs font-normal text-slate-500">Lists every lead to contact the next day and at what time. {whatsAppConfig?.lastDigestSentOn?`Last sent ${whatsAppConfig.lastDigestSentOn}.`:'Not sent yet.'}</span></label>
        </div>
        <div className="mt-4"><button type="button" disabled={sendingTestDigest} onClick={()=>void sendTestDigest()} className="inline-flex items-center gap-2 rounded-md border border-emerald-800 px-3 py-2 text-sm font-medium text-emerald-900 disabled:opacity-50"><Send size={14}/>{sendingTestDigest?'Sending test...':'Send a test digest now'}</button></div>
        <div className="mt-5 rounded-lg border border-blue-200 bg-blue-50 p-4"><h3 className="font-semibold text-blue-950">WhatsApp webhook setup</h3><p className="mt-1 text-sm leading-6 text-blue-900">In the Meta Developer App, add this callback URL and verify token to the WhatsApp Business Account webhook, then subscribe to the <code>messages</code> field. The app must be publicly reachable over HTTPS.</p><div className="mt-3 flex flex-wrap items-center gap-2"><code className="min-w-0 flex-1 break-all rounded bg-white px-3 py-2 text-xs text-slate-800">{whatsAppConfig?.webhookUrl||'Save settings to get the callback URL'}</code><button type="button" disabled={!whatsAppConfig?.webhookUrl} onClick={()=>void copy(whatsAppConfig?.webhookUrl||'','WhatsApp webhook URL')} className="inline-flex items-center gap-2 rounded-md border border-blue-300 bg-white px-3 py-2 text-sm font-medium disabled:opacity-50"><Copy size={14}/>Copy URL</button></div><p className="mt-2 text-xs text-blue-900">Choose a first follow-up in CRM → Automatic inquiry assignment. Webhook deliveries are retried, and duplicate WhatsApp message IDs are ignored.</p></div>
        <div className="mt-5 flex flex-wrap items-center gap-3"><button type="button" disabled={savingWhatsApp} onClick={()=>void saveWhatsApp()} className="inline-flex items-center gap-2 rounded-md bg-emerald-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><Save size={15}/>{savingWhatsApp?'Saving...':'Save WhatsApp settings'}</button>{whatsAppConfig?.updatedAt&&<span className="text-xs text-slate-500">Saved {new Date(whatsAppConfig.updatedAt).toLocaleString()}</span>}</div>
        <div className="mt-6"><div className="flex items-center justify-between gap-3"><div><h3 className="font-semibold">Recent WhatsApp events</h3><p className="mt-1 text-sm text-slate-500">Webhook deliveries and CRM lead processing status.</p></div><button type="button" onClick={()=>void refreshWhatsAppEvents()} className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50">Refresh</button></div><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[700px] text-left text-sm"><thead className="border-b text-xs uppercase text-slate-500"><tr><th className="py-2">Received</th><th className="px-3 py-2">Message ID</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Attempts</th><th className="px-3 py-2">CRM lead</th><th className="px-3 py-2">Last error</th></tr></thead><tbody className="divide-y">{whatsAppEvents.map(event=><tr key={event.id}><td className="py-3 whitespace-nowrap">{new Date(event.received_at).toLocaleString()}</td><td className="px-3 py-3">{event.event_id}</td><td className="px-3 py-3">{event.status}</td><td className="px-3 py-3">{event.attempts}</td><td className="px-3 py-3">{event.lead_id||'—'}</td><td className="max-w-sm px-3 py-3 text-xs text-rose-700">{event.last_error||'—'}</td></tr>)}{!whatsAppEvents.length&&<tr><td colSpan={6} className="py-8 text-center text-sm text-slate-400">No WhatsApp events received yet.</td></tr>}</tbody></table></div></div>
      </section>
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3"><div><h2 className="font-semibold">Recent Meta events</h2><p className="mt-1 text-sm text-slate-500">Webhook deliveries and lead processing attempts. Payloads and personal data are not displayed here.</p></div><button type="button" onClick={()=>void refreshEvents()} className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50">Refresh</button></div>
        <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[700px] text-left text-sm"><thead className="border-b text-xs uppercase text-slate-500"><tr><th className="py-2">Received</th><th className="px-3 py-2">Meta lead ID</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Attempts</th><th className="px-3 py-2">CRM lead</th><th className="px-3 py-2">Last error</th></tr></thead><tbody className="divide-y">{events.map(event=><tr key={event.id}><td className="py-3 whitespace-nowrap">{new Date(event.received_at).toLocaleString()}</td><td className="px-3 py-3">{event.event_id}</td><td className="px-3 py-3"><span className={`rounded-full px-2 py-1 text-xs font-medium ${event.status==='processed'?'bg-emerald-100 text-emerald-800':event.status==='failed'?'bg-rose-100 text-rose-800':'bg-amber-100 text-amber-800'}`}>{event.status}</span></td><td className="px-3 py-3">{event.attempts}</td><td className="px-3 py-3">{event.lead_id||'—'}</td><td className="max-w-sm px-3 py-3 text-xs text-rose-700">{event.last_error||'—'}</td></tr>)}{!events.length&&<tr><td colSpan={6} className="py-8 text-center text-sm text-slate-400">No Meta events received yet.</td></tr>}</tbody></table></div>
      </section>
    </main>
  </div>;
}
