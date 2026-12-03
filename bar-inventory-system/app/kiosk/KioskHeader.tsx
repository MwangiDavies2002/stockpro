'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BarChart3, Boxes, CircleDollarSign, CreditCard, LogOut, Package, ReceiptText, ShoppingCart, Store, Users } from 'lucide-react';
import Cookies from 'js-cookie';
import { toast } from 'sonner';
import { useAccess } from '../components/AccessBoundary';
import { authApi } from '../lib/api';
import { canVisit } from '../lib/access';

const navItems = [
  { label: 'Dashboard', href: '/kiosk', icon: BarChart3 },
  { label: 'Sell', href: '/pos', icon: ShoppingCart },
  { label: 'Stock', href: '/kiosk/stock', icon: Package },
  { label: 'Orders', href: '/orders', icon: Boxes },
  { label: 'Sales', href: '/sales', icon: ReceiptText },
  { label: 'Cash', href: '/payments', icon: CircleDollarSign },
  { label: 'Team', href: '/users', icon: Users },
  { label: 'Reports', href: '/reports', icon: BarChart3 },
];

export default function KioskHeader() {
  const { user, access } = useAccess();
  const pathname = usePathname().replace(/\/$/, '') || '/kiosk';
  const visibleNavItems = canVisit(access, '/purchases/create')
    ? [...navItems, { label: 'Purchases', href: '/purchases/create', icon: ShoppingCart }]
    : navItems;

  async function signOut() {
    try {
      await authApi.logout();
      Cookies.remove('token');
      window.location.assign('/login');
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Could not sign out. Please try again.');
    }
  }

  return (
    <header className="border-b border-sky-200 bg-[#d4e9ff]">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-800 text-white"><Store size={22} /></span>
          <div><p className="font-bold leading-tight">{user?.business?.name || 'Your shop'}</p><p className="text-sm text-slate-600">{user?.name || 'Kiosk'}</p></div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/payments" className="rounded-lg border border-emerald-800/30 bg-white/50 px-3 py-2 text-sm">M-Pesa</Link>
          <Link href="/subscription" className="rounded-lg border border-emerald-800/30 bg-white/50 px-3 py-2 text-sm">Plan</Link>
          <button onClick={signOut} className="flex items-center gap-2 rounded-lg border border-emerald-800/30 bg-white/50 px-3 py-2 text-sm"><LogOut size={15} />Sign out</button>
        </div>
      </div>
      <nav className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-2" aria-label="Kiosk navigation">
        {visibleNavItems.map(({ label, href, icon: Icon }) => (
          <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined} className={`flex shrink-0 items-center gap-2 border-b-2 px-3 py-3 text-sm ${pathname === href ? 'border-emerald-800 font-semibold text-emerald-900' : 'border-transparent hover:border-emerald-700'}`}>
            <Icon size={16} />{label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
