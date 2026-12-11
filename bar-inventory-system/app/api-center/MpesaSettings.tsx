'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Save, Send, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { mpesaApi } from '../lib/api';

const field = 'mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-100';

type MpesaConfig = {
  enabled: boolean;
  environment: 'sandbox' | 'production';
  consumerKeyConfigured: boolean;
  consumerSecretConfigured: boolean;
  shortcodeConfigured: boolean;
  passkeyConfigured: boolean;
  collectionType: 'paybill' | 'till';
  tillNumberConfigured: boolean;
  nominatedNumber: string;
  pullShortcode: string;
  callbackUrl: string | null;
  callbackConfigured: boolean;
  encryptionKeyConfigured: boolean;
  updatedAt: string | null;
};

type MpesaLog = { id: number; direction: string; kind: string; status_code: number | null; duration_ms: number | null; summary: string | null; created_at: string };

const masked = (ok: boolean) => ok ? 'Saved securely — leave blank to keep' : '';

export default function MpesaSettings({ onBack }: { onBack: () => void }) {
  const [config, setConfig] = useState<MpesaConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [prompting, setPrompting] = useState(false);
  const [logs, setLogs] = useState<MpesaLog[]>([]);
  const [draft, setDraft] = useState({ environment: 'sandbox' as 'sandbox' | 'production', consumerKey: '', consumerSecret: '', shortcode: '', passkey: '', collectionType: 'paybill' as 'paybill' | 'till', tillNumber: '', nominatedNumber: '', pullShortcode: '' });
  const [promptForm, setPromptForm] = useState({ phone: '', amount: '1' });
  const [reveal, setReveal] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [configRes, logsRes] = await Promise.all([mpesaApi.getConfig(), mpesaApi.getLogs()]);
      const next = configRes.data as MpesaConfig;
      setConfig(next);
      setLogs(logsRes.data as MpesaLog[]);
      setDraft(current => ({
        ...current,
        environment: next.environment,
        collectionType: next.collectionType,
        nominatedNumber: next.nominatedNumber || '',
        pullShortcode: next.pullShortcode || '',
      }));
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Could not load M-Pesa settings');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  function patch<K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) {
    setDraft(current => ({ ...current, [key]: value }));
  }

  async function saveAndTest() {
    setSaving(true);
    try {
      await mpesaApi.updateConfig({
        environment: draft.environment,
        consumerKey: draft.consumerKey || undefined,
        consumerSecret: draft.consumerSecret || undefined,
        shortcode: draft.shortcode || undefined,
        passkey: draft.passkey || undefined,
        collectionType: draft.collectionType,
        tillNumber: draft.tillNumber || undefined,
        nominatedNumber: draft.nominatedNumber,
        pullShortcode: draft.pullShortcode,
      });
      setDraft(current => ({ ...current, consumerKey: '', consumerSecret: '', passkey: '', tillNumber: '' }));
      toast.success('M-Pesa credentials saved');
      const refreshed = (await mpesaApi.getConfig()).data as MpesaConfig;
      setConfig(refreshed);
      await testConnection();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Could not save M-Pesa settings');
    } finally {
      setSaving(false);
    }
  }

  async function testConnection() {
    setTesting(true);
    try {
      const response = await mpesaApi.testConnection();
      toast.success(response.data.message || 'Connected to Safaricom');
      const logsRes = await mpesaApi.getLogs();
      setLogs(logsRes.data as MpesaLog[]);
      if (!config?.enabled) {
        try {
          await mpesaApi.updateConfig({
            enabled: true,
            environment: config?.environment || draft.environment,
            collectionType: config?.collectionType || draft.collectionType,
            nominatedNumber: draft.nominatedNumber,
            pullShortcode: draft.pullShortcode,
          });
          const enabled = (await mpesaApi.getConfig()).data as MpesaConfig;
          setConfig(enabled);
        } catch (error: any) {
          toast.error(error?.response?.data?.message || 'Test passed, but M-Pesa could not be enabled');
        }
      }
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Could not reach Safaricom');
      try { setLogs((await mpesaApi.getLogs()).data as MpesaLog[]); } catch { /* ignore */ }
    } finally {
      setTesting(false);
    }
  }

  async function disconnect() {
    if (!confirm('Remove the saved M-Pesa credentials? Payments already received are kept.')) return;
    try {
      const response = await mpesaApi.deleteConfig();
      toast.success(response.data.message || 'M-Pesa credentials removed');
      await load();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Could not remove M-Pesa credentials');
    }
  }

  async function sendPrompt() {
    const amount = Number(promptForm.amount);
    if (!promptForm.phone.trim() || !Number.isInteger(amount) || amount < 1) {
      toast.error('Enter a phone number and a positive amount');
      return;
    }
    setPrompting(true);
    try {
      await mpesaApi.initiateSTK({ phone: promptForm.phone.trim(), amount, purpose: 'sale', requestId: `mpesa-test-${Date.now()}` });
      toast.success('STK prompt sent — check the phone and enter your M-Pesa PIN');
      const logsRes = await mpesaApi.getLogs();
      setLogs(logsRes.data as MpesaLog[]);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Could not send the STK prompt');
    } finally {
      setPrompting(false);
    }
  }

  const connected = Boolean(config?.enabled);
  const envLabel = config?.environment === 'production' ? 'live' : 'sandbox';

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">M-Pesa (Safaricom Daraja){connected && <span className="ml-2 inline-block rounded-full bg-rose-100 px-2.5 py-0.5 align-middle text-xs font-semibold text-rose-800">connected</span>}</h2>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">STK Push (Lipa na M-Pesa Online), payment callbacks, status query and automatic matching to customers.</p>
        </div>
        <button type="button" onClick={onBack} className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"><ArrowLeft size={14} />Back to API center</button>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="font-semibold text-slate-900">Credentials</h3>
          <label className="mt-4 block text-sm font-medium">Environment
            <select className={field} value={draft.environment} onChange={event => patch('environment', event.target.value as 'sandbox' | 'production')}>
              <option value="production">Live - real transactions</option>
              <option value="sandbox">Sandbox - test transactions</option>
            </select>
          </label>
          <label className="mt-4 block text-sm font-medium">Consumer key *
            <div className="flex gap-2">
              <input className={field} type={reveal.consumerKey ? 'text' : 'password'} value={draft.consumerKey} onChange={event => patch('consumerKey', event.target.value)} autoComplete="new-password" placeholder={masked(config?.consumerKeyConfigured ?? false)} />
              <button type="button" onClick={() => setReveal(current => ({ ...current, consumerKey: !current.consumerKey }))} className="mt-1 shrink-0 rounded-md border border-slate-300 px-2 hover:bg-slate-50">{reveal.consumerKey ? <EyeOff size={15} /> : <Eye size={15} />}</button>
            </div>
          </label>
          <label className="mt-4 block text-sm font-medium">Consumer secret *
            <div className="flex gap-2">
              <input className={field} type={reveal.consumerSecret ? 'text' : 'password'} value={draft.consumerSecret} onChange={event => patch('consumerSecret', event.target.value)} autoComplete="new-password" placeholder={masked(config?.consumerSecretConfigured ?? false)} />
              <button type="button" onClick={() => setReveal(current => ({ ...current, consumerSecret: !current.consumerSecret }))} className="mt-1 shrink-0 rounded-md border border-slate-300 px-2 hover:bg-slate-50">{reveal.consumerSecret ? <EyeOff size={15} /> : <Eye size={15} />}</button>
            </div>
          </label>
          <label className="mt-4 block text-sm font-medium">Paybill number - or, for a till, the store (head office) number *
            <input className={field} inputMode="numeric" value={draft.shortcode} onChange={event => patch('shortcode', event.target.value)} placeholder={config?.shortcodeConfigured ? 'Saved — leave blank to keep' : 'e.g. 4483236'} />
            <span className="mt-1 block text-xs font-normal text-slate-500">For Buy Goods this is the store number the Lipa na M-Pesa Online passkey was issued for, not the till.</span>
          </label>
          <label className="mt-4 block text-sm font-medium">Lipa na M-Pesa passkey *
            <div className="flex gap-2">
              <input className={field} type={reveal.passkey ? 'text' : 'password'} value={draft.passkey} onChange={event => patch('passkey', event.target.value)} autoComplete="new-password" placeholder={masked(config?.passkeyConfigured ?? false)} />
              <button type="button" onClick={() => setReveal(current => ({ ...current, passkey: !current.passkey }))} className="mt-1 shrink-0 rounded-md border border-slate-300 px-2 hover:bg-slate-50">{reveal.passkey ? <EyeOff size={15} /> : <Eye size={15} />}</button>
            </div>
          </label>
          <label className="mt-4 block text-sm font-medium">Collection type *
            <select className={field} value={draft.collectionType} onChange={event => patch('collectionType', event.target.value as 'paybill' | 'till')}>
              <option value="paybill">Paybill</option>
              <option value="till">Till (Buy Goods)</option>
            </select>
          </label>
          <label className="mt-4 block text-sm font-medium">Till number (Buy Goods only)
            <input className={field} inputMode="numeric" value={draft.tillNumber} onChange={event => patch('tillNumber', event.target.value)} placeholder={config?.tillNumberConfigured ? 'Saved — leave blank to keep' : 'The number that receives the money'} />
            <span className="mt-1 block text-xs font-normal text-slate-500">Required for a till; the number that receives the money. Leave blank for a paybill.</span>
          </label>
          <label className="mt-4 block text-sm font-medium">Nominated number (Pull Transactions)
            <input className={field} inputMode="tel" value={draft.nominatedNumber} onChange={event => patch('nominatedNumber', event.target.value)} placeholder="M-Pesa administrator phone" />
            <span className="mt-1 block text-xs font-normal text-slate-500">The M-Pesa administrator&apos;s phone, as registered with Safaricom. Lets cashiers fetch payments from Safaricom when a prompt fails. Safaricom must enable the Pull Transactions API for your shortcode.</span>
          </label>
          <label className="mt-4 block text-sm font-medium">Shortcode to pull from
            <input className={field} inputMode="numeric" value={draft.pullShortcode} onChange={event => patch('pullShortcode', event.target.value)} placeholder={config?.pullShortcode || 'Blank = the business shortcode'} />
            <span className="mt-1 block text-xs font-normal text-slate-500">Only if Safaricom enabled pulling on a different number (e.g. the till). Blank = the business shortcode.</span>
          </label>
          <button type="button" disabled={saving || loading} onClick={() => void saveAndTest()} className="mt-5 inline-flex items-center gap-2 rounded-md bg-emerald-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><Save size={15} />{saving ? 'Saving...' : 'Save & test connection'}</button>
          <p className="mt-3 flex items-start gap-2 text-xs leading-5 text-slate-500"><ShieldCheck size={15} className="mt-0.5 shrink-0" />Credentials are encrypted before storage and never returned by the API. Pending M-Pesa payments must settle before credentials can change.</p>
        </section>

        <div className="space-y-5">
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="font-semibold text-slate-900">Status</h3>
            <p className="mt-2 text-sm leading-6 text-slate-600">{connected ? `Connected to Safaricom ${envLabel === 'live' ? 'production' : 'sandbox'}. Payment results come back on a secret callback address (shown masked below).` : 'Not connected yet. Save your Daraja credentials, then test the connection — a successful test connects and enables STK Push.'}</p>
            {config?.updatedAt && <p className="mt-2 text-xs text-slate-500">Checked {new Date(config.updatedAt).toLocaleString()}</p>}
            <p className="mt-4 text-sm text-slate-600">Callback address - sent to Safaricom with each prompt; nothing to set up. Its secret part is hidden.</p>
            <code className="mt-2 block break-all rounded-md bg-slate-900 px-3 py-2 text-xs text-slate-100">{config?.callbackUrl || 'Set MPESA_CALLBACK_URL in the backend environment to enable payments'}</code>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" disabled={testing} onClick={() => void testConnection()} className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 disabled:opacity-50">{testing ? 'Testing...' : connected ? 'Test again' : 'Test connection'}</button>
              <button type="button" disabled={!config?.consumerKeyConfigured} onClick={() => void disconnect()} className="inline-flex items-center gap-2 rounded-md border border-rose-200 bg-white px-3 py-2 text-sm font-medium text-rose-700 disabled:opacity-50">Disconnect</button>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="font-semibold text-slate-900">Send a test STK prompt</h3>
            <p className="mt-1 text-sm leading-6 text-slate-600">Proves the full loop: prompt, customer PIN, callback, recorded payment. Use a small amount on your own phone.</p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-medium">Phone *<input className={field} inputMode="tel" value={promptForm.phone} onChange={event => setPromptForm(current => ({ ...current, phone: event.target.value }))} placeholder="0712 345 678" /></label>
              <label className="text-sm font-medium">Amount *<input className={field} inputMode="numeric" value={promptForm.amount} onChange={event => setPromptForm(current => ({ ...current, amount: event.target.value }))} placeholder="1" /></label>
            </div>
            <button type="button" disabled={prompting || !connected} onClick={() => void sendPrompt()} className="mt-4 inline-flex items-center gap-2 rounded-md bg-[#aa2620] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><Send size={14} />{prompting ? 'Sending...' : 'Send prompt'}</button>
            {!connected && <p className="mt-2 text-xs text-slate-500">Connect and enable M-Pesa first.</p>}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="font-semibold text-slate-900">Recent calls</h3>
            <div className="mt-3 max-h-80 overflow-y-auto">
              <table className="w-full min-w-[520px] text-left text-sm">
                <thead className="border-b text-xs uppercase text-slate-500"><tr><th className="py-2">When</th><th className="px-2 py-2">Direction</th><th className="px-2 py-2">Call</th><th className="px-2 py-2">Status</th><th className="px-2 py-2">Detail</th></tr></thead>
                <tbody className="divide-y">
                  {logs.map(log => (
                    <tr key={log.id}>
                      <td className="py-2 whitespace-nowrap text-slate-600">{new Date(log.created_at).toLocaleString()}</td>
                      <td className="px-2 py-2 text-slate-600">{log.direction === 'in' ? 'in' : 'out'}</td>
                      <td className="px-2 py-2 font-mono text-xs">{log.kind}</td>
                      <td className="px-2 py-2">{log.status_code === null ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">error</span> : <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">{log.status_code}</span>}{log.duration_ms !== null && <span className="ml-1 text-xs text-slate-400">{log.duration_ms} ms</span>}</td>
                      <td className="max-w-[220px] px-2 py-2 text-xs text-slate-500">{log.summary || '-'}</td>
                    </tr>
                  ))}
                  {!logs.length && <tr><td colSpan={5} className="py-6 text-center text-sm text-slate-400">No M-Pesa API calls yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
