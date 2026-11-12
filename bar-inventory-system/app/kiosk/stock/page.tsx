'use client';

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronRight, Plus, Search } from 'lucide-react';
import { toast } from 'sonner';
import { useAccess } from '../../components/AccessBoundary';
import { canAct, canVisit } from '../../lib/access';
import { inventoryApi, locationsApi } from '../../lib/api';
import KioskHeader from '../KioskHeader';

type Product = {
  id: number;
  name: string;
  unit: string;
  stock: number;
  threshold: number;
  price: number;
  cost: number;
  barcode?: string;
  location_id: number;
};
type Location = { id: number; name: string; active?: boolean | number };
type Movement = {
  id: number;
  item_id: number;
  item_name: string;
  unit: string;
  change_type: string;
  qty_change: number;
  after_stock: number;
  created_at: string;
  user_name?: string | null;
  note?: string | null;
};

const money = (value: number) => Number(value || 0).toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const message = (error: any) => error?.response?.data?.message || error?.message || 'Could not complete the request';

export default function KioskStockPage() {
  const { access } = useAccess();
  const canCreate = canAct(access, 'inventory', 'create');
  const canEdit = canAct(access, 'inventory', 'update');
  const canPurchase = canVisit(access, '/purchases/create');
  const [products, setProducts] = useState<Product[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [savingItem, setSavingItem] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editValues, setEditValues] = useState({ name: '', price: '', cost: '', threshold: '', barcode: '' });
  const [counts, setCounts] = useState<Record<number, { quantity: string; reason: string; requestId: string; attempted: boolean }>>({});
  const [savingCount, setSavingCount] = useState<number | null>(null);
  const addLock = useRef(false);
  const editLock = useRef(false);
  const countLocks = useRef(new Set<number>());
  const [form, setForm] = useState({ name: '', price: '', stock: '0', cost: '', threshold: '5', barcode: '' });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [productsResponse, locationsResponse, movementsResponse] = await Promise.all([
        inventoryApi.getAll(),
        locationsApi.getAll(),
        inventoryApi.getMovements(),
      ]);
      setProducts(productsResponse.data);
      setLocations(locationsResponse.data);
      setMovements(movementsResponse.data);
    } catch (error) {
      toast.error(message(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return products.filter(item => !term || item.name.toLowerCase().includes(term) || String(item.barcode || '').toLowerCase().includes(term));
  }, [products, search]);

  async function addItem(event: FormEvent) {
    event.preventDefault();
    if (!canCreate || addLock.current) return;
    const locationId = Number(locations.find(location => location.active !== false && location.active !== 0)?.id);
    if (!locationId) {
      toast.error('Set up an active shop location before adding stock');
      return;
    }
    if (!form.name.trim() || !Number.isFinite(Number(form.price)) || Number(form.price) <= 0 ||
      !Number.isInteger(Number(form.stock)) || Number(form.stock) < 0 ||
      !Number.isFinite(Number(form.cost || 0)) || Number(form.cost || 0) < 0 ||
      !Number.isInteger(Number(form.threshold)) || Number(form.threshold) < 0) {
      toast.error('Enter an item name, valid selling price and whole-number stock levels');
      return;
    }
    addLock.current = true;
    setSavingItem(true);
    try {
      await inventoryApi.create({
        requestId: crypto.randomUUID(),
        name: form.name.trim(),
        category: '',
        unit: 'Pieces',
        locationId,
        stock: Number(form.stock),
        threshold: Number(form.threshold),
        cost: Number(form.cost || 0),
        price: Number(form.price),
        barcode: form.barcode.trim() || undefined,
      });
      setForm({ name: '', price: '', stock: '0', cost: '', threshold: '5', barcode: '' });
      toast.success('Item added to stock');
      await load();
    } catch (error) {
      toast.error(message(error));
    } finally {
      addLock.current = false;
      setSavingItem(false);
    }
  }

  function startEdit(item: Product) {
    setEditingId(item.id);
    setEditValues({ name: item.name, price: String(item.price), cost: String(item.cost), threshold: String(item.threshold), barcode: item.barcode || '' });
  }

  async function saveEdit(item: Product) {
    if (!canEdit || editLock.current) return;
    if (!editValues.name.trim() || !Number.isFinite(Number(editValues.price)) || Number(editValues.price) <= 0 ||
      !Number.isFinite(Number(editValues.cost)) || Number(editValues.cost) < 0 ||
      !Number.isInteger(Number(editValues.threshold)) || Number(editValues.threshold) < 0) {
      toast.error('Enter a name, valid price and whole-number reorder level');
      return;
    }
    editLock.current = true;
    try {
      const response = await inventoryApi.update(item.id, {
        name: editValues.name.trim(),
        price: Number(editValues.price),
        threshold: Number(editValues.threshold),
        barcode: editValues.barcode.trim() || undefined,
        stock: undefined,
        ...(Number(item.stock) > 0 ? { cost: undefined } : { cost: Number(editValues.cost) }),
      });
      setProducts(current => current.map(product => product.id === item.id ? response.data : product));
      setEditingId(null);
      toast.success('Item details saved');
    } catch (error) {
      toast.error(message(error));
    } finally {
      editLock.current = false;
    }
  }

  async function saveCount(item: Product) {
    const count = counts[item.id];
    if (!canEdit || countLocks.current.has(item.id)) return;
    const actual = Number(count?.quantity);
    if (!Number.isInteger(actual) || actual < 0) {
      toast.error('Enter the whole-number quantity you counted');
      return;
    }
    if (count.reason.trim().length < 5) {
      toast.error('Add a short reason for this stock correction');
      return;
    }
    const difference = actual - Number(item.stock);
    if (difference === 0) {
      toast.info('Count matches the stock on record');
      return;
    }
    countLocks.current.add(item.id);
    setSavingCount(item.id);
    setCounts(current => ({ ...current, [item.id]: { ...current[item.id], attempted: true } }));
    try {
      const response = await inventoryApi.adjustStock(item.id, {
        quantity: difference,
        reason: count.reason.trim(),
        requestId: count.requestId,
      });
      setProducts(current => current.map(product => product.id === item.id ? response.data : product));
      setCounts(current => ({ ...current, [item.id]: { quantity: '', reason: '', requestId: '', attempted: false } }));
      toast.success(`${item.name} stock updated to ${actual}`);
      try {
        const movementsResponse = await inventoryApi.getMovements();
        setMovements(movementsResponse.data);
      } catch {
        toast.error('Stock was updated, but movement history could not be refreshed');
      }
    } catch (error) {
      toast.error(message(error));
      setCounts(current => ({ ...current, [item.id]: { ...current[item.id], attempted: true } }));
    } finally {
      countLocks.current.delete(item.id);
      setSavingCount(null);
    }
  }

  return (
    <div className="min-h-screen bg-[#c8e1f2] text-slate-900">
      <KioskHeader />
      <main className="mx-auto max-w-5xl space-y-3 px-4 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-bold">Stock</h1>
          <label className="flex items-center gap-2 rounded-lg border border-sky-200 bg-[#d4e9ff] px-3 py-2">
            <Search size={16} className="text-slate-500" />
            <input aria-label="Find an item" placeholder="Find an item" value={search} onChange={event => setSearch(event.target.value)} className="w-52 bg-transparent text-sm outline-none" />
          </label>
        </div>

        {canCreate && <section className="rounded-xl border border-sky-200 bg-[#d4e9ff] p-4">
          <button type="button" aria-expanded={adding} onClick={() => setAdding(open => !open)} className="mb-3 flex items-center gap-2 font-medium">
            {adding ? <ChevronDown size={16} /> : <ChevronRight size={16} />}<Plus size={16} className="text-violet-700" />Add a new item
          </button>
          {adding && <form onSubmit={addItem} className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">Item name *<input required maxLength={150} value={form.name} onChange={event => setForm(current => ({ ...current, name: event.target.value }))} placeholder="e.g. Sugar 1kg" className="mt-1 w-full rounded-md border border-sky-200 bg-transparent p-2.5" /></label>
            <label className="text-sm">Selling price (KES) *<input required min="0.01" step="0.01" type="number" value={form.price} onChange={event => setForm(current => ({ ...current, price: event.target.value }))} className="mt-1 w-full rounded-md border border-sky-200 bg-transparent p-2.5" /></label>
            <label className="text-sm">How many do you have now?<input min="0" step="1" type="number" value={form.stock} onChange={event => setForm(current => ({ ...current, stock: event.target.value }))} className="mt-1 w-full rounded-md border border-sky-200 bg-transparent p-2.5" /></label>
            <label className="text-sm">What you paid for one (optional)<input min="0" step="0.01" type="number" value={form.cost} onChange={event => setForm(current => ({ ...current, cost: event.target.value }))} className="mt-1 w-full rounded-md border border-sky-200 bg-transparent p-2.5" /></label>
            <label className="text-sm">Warn me when it falls to<input min="0" step="1" type="number" value={form.threshold} onChange={event => setForm(current => ({ ...current, threshold: event.target.value }))} className="mt-1 w-full rounded-md border border-sky-200 bg-transparent p-2.5" /></label>
            <label className="text-sm">Barcode (optional)<input maxLength={100} value={form.barcode} onChange={event => setForm(current => ({ ...current, barcode: event.target.value }))} className="mt-1 w-full rounded-md border border-sky-200 bg-transparent p-2.5" /></label>
            <div className="sm:col-span-2"><button disabled={savingItem} className="flex items-center gap-2 rounded-lg bg-emerald-800 px-4 py-2.5 font-medium text-white disabled:opacity-60"><Plus size={16} />{savingItem ? 'Adding…' : 'Add item'}</button></div>
          </form>}
        </section>}

        <section className="overflow-hidden rounded-xl border border-sky-200 bg-[#d4e9ff]">
          <div className="grid grid-cols-[minmax(110px,1.3fr)_repeat(3,minmax(65px,.8fr))_minmax(110px,1.5fr)_auto] gap-2 border-b border-sky-200 px-3 py-3 text-xs font-medium text-slate-600 sm:px-4">
            <span>Item</span><span>On hand</span><span>Sells for</span><span>Cost</span><span>Count it</span><span />
          </div>
          {loading ? <p className="p-5 text-center text-sm text-slate-600">Loading stock…</p> : filtered.map(item => (
            <div key={item.id} className="border-b border-sky-100 px-3 py-3 last:border-0 sm:px-4">
              <div className="grid grid-cols-[minmax(110px,1.3fr)_repeat(3,minmax(65px,.8fr))_minmax(110px,1.5fr)_auto] items-center gap-2 text-sm">
                <strong className="truncate">{item.name}</strong>
                <span>{Number(item.stock).toLocaleString()} <span className="text-xs text-slate-500">{item.unit}</span></span>
                <span>{money(item.price)}</span>
                <span>{money(item.cost)}</span>
                <div className="flex min-w-0 flex-wrap gap-1">
                  <input aria-label={`Counted quantity for ${item.name}`} disabled={counts[item.id]?.attempted} type="number" min="0" step="1" value={counts[item.id]?.quantity ?? ''} onChange={event => setCounts(current => ({ ...current, [item.id]: { quantity: event.target.value, reason: current[item.id]?.reason || '', requestId: current[item.id]?.requestId || crypto.randomUUID(), attempted: false } }))} placeholder="Count" className="w-16 rounded-md border border-sky-300 bg-transparent px-2 py-2 disabled:opacity-60" />
                  <input aria-label={`Correction reason for ${item.name}`} disabled={counts[item.id]?.attempted} value={counts[item.id]?.reason ?? ''} onChange={event => setCounts(current => ({ ...current, [item.id]: { quantity: current[item.id]?.quantity || '', reason: event.target.value, requestId: current[item.id]?.requestId || crypto.randomUUID(), attempted: false } }))} placeholder="Why" className="min-w-16 flex-1 rounded-md border border-sky-300 bg-transparent px-2 py-2 disabled:opacity-60" />
                  <button disabled={!canEdit || savingCount === item.id} onClick={() => void saveCount(item)} className="rounded-lg border border-emerald-800/40 bg-white/40 px-2 py-2 text-xs font-medium disabled:opacity-50">{savingCount === item.id ? 'Saving…' : counts[item.id]?.attempted ? 'Retry' : 'Save'}</button>
                </div>
                <button aria-label={`${editingId === item.id ? 'Close' : 'Edit'} ${item.name}`} onClick={() => editingId === item.id ? setEditingId(null) : startEdit(item)} className="flex items-center gap-1 px-1 text-xs underline"><ChevronRight size={14} />Edit</button>
              </div>
              {canPurchase && <Link href={`/purchases/create?itemId=${item.id}`} className="mt-2 inline-flex items-center gap-1 text-xs text-emerald-900 underline"><Plus size={13} />Add stock through a purchase</Link>}
              {editingId === item.id && <div className="mt-3 grid gap-2 rounded-lg border border-sky-200 bg-white/30 p-3 sm:grid-cols-2">
                <label className="text-xs">Item name<input value={editValues.name} onChange={event => setEditValues(current => ({ ...current, name: event.target.value }))} className="mt-1 w-full rounded border border-sky-300 bg-transparent p-2 text-sm" /></label>
                <label className="text-xs">Selling price<input type="number" min="0.01" step="0.01" value={editValues.price} onChange={event => setEditValues(current => ({ ...current, price: event.target.value }))} className="mt-1 w-full rounded border border-sky-300 bg-transparent p-2 text-sm" /></label>
                <label className="text-xs">Reorder at<input type="number" min="0" step="1" value={editValues.threshold} onChange={event => setEditValues(current => ({ ...current, threshold: event.target.value }))} className="mt-1 w-full rounded border border-sky-300 bg-transparent p-2 text-sm" /></label>
                <label className="text-xs">Barcode<input value={editValues.barcode} onChange={event => setEditValues(current => ({ ...current, barcode: event.target.value }))} className="mt-1 w-full rounded border border-sky-300 bg-transparent p-2 text-sm" /></label>
                {item.stock <= 0 && <label className="text-xs">Cost per item<input type="number" min="0" step="0.01" value={editValues.cost} onChange={event => setEditValues(current => ({ ...current, cost: event.target.value }))} className="mt-1 w-full rounded border border-sky-300 bg-transparent p-2 text-sm" /></label>}
                <button onClick={() => void saveEdit(item)} disabled={!canEdit} className="self-end rounded-lg bg-emerald-800 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">Save changes</button>
              </div>}
            </div>
          ))}
          {!loading && !filtered.length && <p className="p-5 text-center text-sm text-slate-600">{search ? 'No matching items.' : 'No items in stock yet. Add your first item above.'}</p>}
        </section>

        <section className="rounded-xl border border-sky-200 bg-[#d4e9ff] p-4">
          <h2 className="font-semibold">Latest stock movement</h2>
          {loading ? <p className="mt-3 text-sm text-slate-600">Loading movements…</p> : movements.length ? <div className="mt-3 divide-y divide-sky-100">
            {movements.slice(0, 10).map(movement => <div key={movement.id} className="grid grid-cols-[minmax(110px,1fr)_minmax(110px,1.2fr)_auto] items-center gap-3 py-2 text-sm">
              <span className="text-xs text-slate-600">{new Date(movement.created_at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
              <span className="truncate">{movement.item_name} {movement.change_type.replaceAll('_', ' ')}</span>
              <strong className={Number(movement.qty_change) < 0 ? 'text-rose-700' : 'text-emerald-800'}>{Number(movement.qty_change) > 0 ? '+' : ''}{movement.qty_change}</strong>
            </div>)}
          </div> : <p className="mt-3 text-sm text-slate-600">No stock movements recorded yet.</p>}
        </section>
      </main>
    </div>
  );
}
