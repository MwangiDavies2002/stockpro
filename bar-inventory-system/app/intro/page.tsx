'use client';
import Link from 'next/link';
import {useEffect,useState} from 'react';
import Cookies from 'js-cookie';
import {
  CreditCard, Package, Receipt, Users, BarChart3, Wallet, ClipboardList, Boxes, Tags, Gift,
  Network, Globe, Landmark, UserCog, ShieldCheck, MapPin, Settings, Smartphone, Plug,
  ShoppingBasket, Truck, ArrowRight, Zap, BadgeCheck, Banknote, ShieldAlert,
} from 'lucide-react';
import { MODULE_DETAILS } from '../lib/access';

const MODULE_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  pos: CreditCard,
  inventory: Package,
  sales: Receipt,
  customers: Users,
  reports: BarChart3,
  expenses: Wallet,
  purchases: ClipboardList,
  suppliers: Boxes,
  discounts: Tags,
  loyalty: Gift,
  network: Network,
  marketplace: Globe,
  accounting: Landmark,
  users: UserCog,
  roles: ShieldCheck,
  locations: MapPin,
  settings: Settings,
  payments: Smartphone,
  integrations: Plug,
  supermarket: ShoppingBasket,
  fleet: Truck,
};

const HIGHLIGHTS = [
  { icon: Zap, title: 'Sell faster', detail: 'POS, kiosk and supermarket modes with barcode scanning, serial-number tracking and split payments.' },
  { icon: Banknote, title: 'Get paid instantly', detail: 'M-Pesa STK push payments post straight into your treasury and reconcile against each sale.' },
  { icon: ShieldAlert, title: 'Stay in control of credit', detail: 'Invoices, quotations, proformas and credit notes with credit-limit prompts you can switch on or off.' },
  { icon: BarChart3, title: 'Know your numbers', detail: 'Live dashboards for gross profit, hourly sales, stock alerts and automatic accounting journals.' },
];

const NAV_LINKS = [
  { label: 'All modules', href: '#all-features' },
  { label: 'Fleet and logistics', href: '#module-fleet' },
  { label: 'Marketplace', href: '#module-marketplace' },
  { label: 'Accounting', href: '#module-accounting' },
  { label: 'Multi-branch', href: '#module-locations' },
  { label: 'Contact', href: '#get-started' },
];

export default function IntroPage() {
  const modules = Object.entries(MODULE_DETAILS);
  const [signedIn,setSignedIn]=useState(false);
  useEffect(()=>{setSignedIn(!!Cookies.get('token'));},[]);
  return (
    <div className="min-h-screen bg-gray-50 scroll-smooth">
      <header className="sticky top-0 z-40 border-b border-gray-200 bg-white/95 backdrop-blur">
        <div className="max-w-6xl mx-auto flex items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-6">
            <span className="flex items-center gap-2 font-semibold text-brand"><Package className="h-5 w-5" /> BMNTRIX</span>
            <nav className="hidden lg:flex items-center gap-5 text-sm text-gray-700">
              {NAV_LINKS.map((link) => (
                <a key={link.label} href={link.href} className="whitespace-nowrap hover:text-brand">{link.label}</a>
              ))}
            </nav>
          </div>
          <nav className="flex items-center gap-2 text-sm">
            {signedIn
              ? <Link href="/" className="rounded-sm bg-brand px-3 py-1.5 font-medium text-white hover:bg-brand-dark">Open your workspace</Link>
              : <>
                  <Link href="/login" className="px-3 py-1.5 font-medium text-gray-700 hover:text-gray-900">Log in</Link>
                  <Link href="/register-business" className="rounded-sm bg-red-500 px-3 py-1.5 font-medium text-white shadow-sm hover:bg-red-600">Start free trial</Link>
                </>}
          </nav>
        </div>
      </header>

      <main>
        <section className="bg-brand text-white">
          <div className="max-w-6xl mx-auto px-4 py-16 sm:px-6 sm:py-20 text-center space-y-6">
            <p className="text-sm font-semibold uppercase tracking-widest text-white/70">Point of sale · Inventory · Accounting</p>
            <h1 className="text-3xl sm:text-5xl font-bold leading-tight">Run your entire shop from one place</h1>
            <p className="mx-auto max-w-2xl text-white/85 text-base sm:text-lg">BMNTRIX brings selling, stock, purchases, expenses and accounting together — with M-Pesa built in and reports you can actually trust.</p>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <Link href="/register-business" className="rounded-sm bg-white px-5 py-2.5 text-sm font-semibold text-brand hover:bg-gray-100">Create your workspace</Link>
              <Link href="/login" className="rounded-sm border border-white/60 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/10">Sign in</Link>
            </div>
            <div className="flex flex-wrap justify-center gap-x-6 gap-y-2 pt-4 text-xs sm:text-sm text-white/75">
              <span className="flex items-center gap-1.5"><BadgeCheck className="h-4 w-4" /> Multi-location stock</span>
              <span className="flex items-center gap-1.5"><BadgeCheck className="h-4 w-4" /> M-Pesa integrated</span>
              <span className="flex items-center gap-1.5"><BadgeCheck className="h-4 w-4" /> Role-based access</span>
              <span className="flex items-center gap-1.5"><BadgeCheck className="h-4 w-4" /> Desktop &amp; mobile</span>
            </div>
          </div>
        </section>

        <section className="max-w-6xl mx-auto px-4 sm:px-6 py-14">
          <h2 className="text-2xl sm:text-3xl font-bold text-center">Everything your business needs</h2>
          <p className="mt-2 text-center text-gray-600">One workspace for every part of the day — from the first sale to the month-end books.</p>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {HIGHLIGHTS.map(({ icon: Icon, title, detail }) => (
              <article key={title} className="rounded-sm border border-gray-200 bg-white p-5">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-sm bg-brand/10 text-brand"><Icon className="h-5 w-5" /></span>
                <h3 className="mt-3 font-semibold">{title}</h3>
                <p className="mt-1 text-sm text-gray-600">{detail}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="all-features" className="border-t border-gray-200 bg-white">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14">
            <h2 className="text-2xl sm:text-3xl font-bold text-center">All features</h2>
            <p className="mt-2 text-center text-gray-600">Every module included in BMNTRIX, each with its own permissions so every team member sees exactly what they need.</p>
            <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {modules.map(([key, mod]) => {
                const Icon = MODULE_ICONS[key] || Plug;
                return (
                  <article key={key} id={`module-${key}`} className="flex scroll-mt-20 gap-3 rounded-sm border border-gray-200 bg-gray-50 p-4">
                    <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-brand text-white"><Icon className="h-4 w-4" /></span>
                    <div>
                      <h3 className="font-semibold text-sm">{mod.label}</h3>
                      <p className="mt-0.5 text-sm text-gray-600">{mod.description}</p>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section id="get-started" className="scroll-mt-20 bg-gray-50">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 text-center space-y-4">
            <h2 className="text-2xl sm:text-3xl font-bold">Ready to get started?</h2>
            <p className="text-gray-600">Create your workspace in minutes — add products, invite your team and start selling today.</p>
            <div className="flex justify-center pt-2">
              <Link href="/register-business" className="inline-flex items-center gap-2 rounded-sm bg-brand px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark">Create your workspace <ArrowRight className="h-4 w-4" /></Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-gray-200 bg-white">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3 px-4 py-5 text-sm text-gray-500 sm:px-6">
          <span className="font-medium text-gray-700">BMNTRIX</span>
          <div className="flex gap-4">
            <Link href="/terms" className="hover:text-gray-800">Terms of use</Link>
            <Link href="/privacy" className="hover:text-gray-800">Privacy</Link>
            <Link href="/login" className="hover:text-gray-800">Sign in</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
