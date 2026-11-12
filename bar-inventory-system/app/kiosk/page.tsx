'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Download, Store } from 'lucide-react';
import { toast } from 'sonner';
import { useAccess } from '../components/AccessBoundary';
import { reportsApi, salesApi } from '../lib/api';
import KioskHeader from './KioskHeader';

type Period = 1 | 7 | 30;
type Sale = { id: number; total: number; payment_method?: string; created_at: string; created_by_name?: string; items?: Array<{ item_name: string; quantity: number }> };
type StockItem = { id: number; name: string; stock: number; threshold: number; cost: number; price: number; status?: string };
type UsageItem = { id: number; name: string; units_sold: number; revenue: number };
type TrendItem = { revenue: number; transactions: number };
type BeforeInstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

const money = (value: number) => `KES ${Number(value || 0).toLocaleString('en-KE', { maximumFractionDigits: 2 })}`;
export default function KioskPage() {
  const { access } = useAccess();
  const [period, setPeriod] = useState<Period>(1);
  const [sales, setSales] = useState<Sale[]>([]);
  const [stock, setStock] = useState<StockItem[]>([]);
  const [usage, setUsage] = useState<UsageItem[]>([]);
  const [trend, setTrend] = useState<TrendItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showInstallBanner, setShowInstallBanner] = useState(true);

  useEffect(() => {
    const handleInstall = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handleInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleInstall);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      reportsApi.getSalesTrend(period),
      reportsApi.getStock(),
      reportsApi.getUsage(period),
      salesApi.getAll(),
    ]).then(([trendRes, stockRes, usageRes, salesRes]) => {
      if (!active) return;
      setTrend(trendRes.data);
      setStock(stockRes.data);
      setUsage(usageRes.data);
      setSales(salesRes.data);
    }).catch((error) => {
      if (active) toast.error(error?.response?.data?.message || 'Could not load the kiosk dashboard');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [period]);

  const totals = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    if (period > 1) start.setDate(start.getDate() - (period - 1));
    const periodSales = sales.filter(sale => new Date(sale.created_at) >= start);
    const collected = (method: string) => periodSales
      .filter(sale => String(sale.payment_method || '').toLowerCase() === method)
      .reduce((sum, sale) => sum + Number(sale.total), 0);
    return {
      revenue: trend.reduce((sum, day) => sum + Number(day.revenue), 0),
      transactions: trend.reduce((sum, day) => sum + Number(day.transactions), 0),
      cash: collected('cash'),
      mobile: collected('mpesa'),
      stockValue: stock.reduce((sum, item) => sum + Number(item.stock) * Number(item.cost || 0), 0),
      lowStock: stock.filter(item => item.status === 'LOW' || item.status === 'OUT' || Number(item.stock) <= Number(item.threshold)).length,
      recentSales: [...periodSales].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, 5),
    };
  }, [period, sales, stock, trend]);

  async function installKiosk() {
    if (!installPrompt) {
      toast.info('Open your browser menu and choose Install app or Add to Home Screen.');
      return;
    }
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') setShowInstallBanner(false);
    setInstallPrompt(null);
  }

  const cards = [
    { title: 'Sales', value: money(totals.revenue), note: `${totals.transactions} sales`, href: '/sales', accent: true },
    { title: 'Cash collected', value: money(totals.cash), note: 'Cash payments', href: '/payments' },
    { title: 'Mobile money', value: money(totals.mobile), note: 'M-Pesa payments', href: '/payments' },
    { title: 'Stock at cost', value: money(totals.stockValue), note: 'Value on the shelf', href: '/kiosk/stock' },
    { title: 'Items running low', value: String(totals.lowStock), note: 'Below reorder level', href: '/kiosk/stock' },
  ];

  return (
    <div className="min-h-screen bg-[#c8e1f2] text-slate-900">
      <KioskHeader />

      <main className="mx-auto max-w-7xl space-y-4 px-4 py-5">
        {showInstallBanner && <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-sky-200 bg-[#d4e9ff]/70 p-4">
          <div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-800 text-white"><Store size={22} /></span><div><h2 className="font-semibold">Put Kiosk on your home screen</h2><p className="text-sm text-slate-600">Open your shop tools like an app on your phone.</p></div></div>
          <div className="flex items-center gap-2"><button onClick={installKiosk} className="flex items-center gap-2 rounded-lg bg-emerald-800 px-4 py-2 text-sm font-medium text-white"><Download size={16} />Install</button><button onClick={() => setShowInstallBanner(false)} aria-label="Dismiss install prompt" className="rounded p-2 text-slate-600 hover:bg-white/60">×</button></div>
        </section>}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h1 className="text-xl font-bold">How the shop is doing</h1><p className="mt-1 text-sm text-slate-600">Sales, cash and stock at a glance.</p></div>
          <div className="flex gap-2" aria-label="Dashboard period">
            {([1, 7, 30] as Period[]).map(days => <button key={days} onClick={() => setPeriod(days)} aria-pressed={period === days} className={`rounded-lg border px-3 py-2 text-sm ${period === days ? 'border-emerald-800 bg-emerald-800 text-white' : 'border-sky-300 bg-[#d4e9ff]'}`}>{days === 1 ? 'Today' : `${days} days`}</button>)}
          </div>
        </div>

        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {cards.map(card => <Link key={card.title} href={card.href} className="rounded-xl border border-sky-200 bg-[#d4e9ff] p-4 transition hover:-translate-y-0.5 hover:shadow-sm">
            <p className="text-sm text-slate-600">{card.title}</p><p className={`mt-2 text-xl font-bold ${card.accent ? 'text-emerald-800' : ''}`}>{loading ? '…' : card.value}</p><p className="mt-1 text-xs text-slate-500">{card.note}</p>
          </Link>)}
        </section>

        <section className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-sky-200 bg-[#d4e9ff] p-4">
            <div className="mb-3 flex items-center justify-between"><div><h2 className="font-semibold">Best sellers</h2><p className="text-sm text-slate-600">Top items for this period</p></div><Link href="/reports" className="text-sm text-emerald-900 underline">Reports</Link></div>
            <div className="grid grid-cols-[1fr_auto_auto] gap-x-4 border-b border-sky-200 pb-2 text-xs uppercase text-slate-600"><span>Item</span><span>Sold</span><span>Sales</span></div>
            {usage.slice(0, 5).map(item => <div key={item.id} className="grid grid-cols-[1fr_auto_auto] gap-x-4 border-b border-sky-100 py-2 text-sm"><span>{item.name}</span><span>{Number(item.units_sold).toLocaleString()}</span><strong>{money(item.revenue)}</strong></div>)}
            {!loading && !usage.length && <p className="py-4 text-center text-sm text-slate-600">No sales in this period yet.</p>}
          </div>

          <div className="rounded-xl border border-sky-200 bg-[#d4e9ff] p-4">
            <div className="mb-3 flex items-center justify-between"><div><h2 className="font-semibold">Recent sales</h2><p className="text-sm text-slate-600">Latest transactions</p></div><Link href="/sales" className="text-sm text-emerald-900 underline">All sales</Link></div>
            <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 border-b border-sky-200 pb-2 text-xs uppercase text-slate-600"><span>When</span><span>Paid</span><span>Total</span></div>
            {totals.recentSales.map(sale => <div key={sale.id} className="grid grid-cols-[1fr_auto_auto] gap-x-3 border-b border-sky-100 py-2 text-sm"><span>{new Date(sale.created_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })} · {sale.created_by_name || 'Staff'}</span><span className="capitalize">{sale.payment_method || 'Cash'}</span><strong>{money(sale.total)}</strong></div>)}
            {!loading && !totals.recentSales.length && <p className="py-4 text-center text-sm text-slate-600">No sales in this period yet.</p>}
          </div>
        </section>

        <div className="flex flex-wrap gap-3">
          <Link href="/pos" className="rounded-lg bg-emerald-800 px-5 py-3 font-semibold text-white">Start a sale</Link>
          <Link href="/kiosk/stock" className="rounded-lg border border-emerald-800/40 bg-[#d4e9ff] px-5 py-3 font-semibold">Manage stock</Link>
          <Link href="/subscription" className="rounded-lg border border-emerald-800/40 bg-[#d4e9ff] px-5 py-3 font-semibold">{access?.plan.id === 'kiosk' ? 'KES 500 / month' : 'Choose Kiosk · KES 500 / month'}</Link>
        </div>
      </main>
    </div>
  );
}
