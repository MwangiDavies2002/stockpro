'use client';

import React from 'react';

type LeadStat = {
  salesperson: string;
  total: number;
  won: number;
  avg_won_minutes: number;
};

const money = (n: number, currency = 'KES') => `${currency} ${Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

export default function LeadStats({ stats }: { stats: LeadStat[] }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      <div className="border-b px-5 py-4">
        <h2 className="font-semibold text-slate-900">Salesperson Performance</h2>
        <p className="mt-1 text-sm text-slate-500">Conversion rates and speed for each team member.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-5 py-3">Salesperson</th>
              <th className="px-4 py-3 text-center">Total Leads</th>
              <th className="px-4 py-3 text-center">Won</th>
              <th className="px-4 py-3 text-center">Conversion</th>
              <th className="px-5 py-3 text-right">Avg. Win Time</th>
            </tr>
          </thead>
          <tbody className="divide-y text-slate-700">
            {stats.map((s, i) => (
              <tr key={i} className="hover:bg-slate-50">
                <td className="px-5 py-3 font-medium text-slate-900">{s.salesperson || 'Unassigned'}</td>
                <td className="px-4 py-3 text-center">{s.total}</td>
                <td className="px-4 py-3 text-center">{s.won}</td>
                <td className="px-4 py-3 text-center">
                  <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
                    (s.won/s.total) > 0.2 ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
                  }`}>
                    {Math.round((s.won / s.total) * 100)}%
                  </span>
                </td>
                <td className="px-5 py-3 text-right font-mono text-xs">
                  {s.avg_won_minutes ? (
                    s.avg_won_minutes > 1440 
                      ? `${Math.round(s.avg_won_minutes / 1440)} days`
                      : `${Math.round(s.avg_won_minutes / 60)} hours`
                  ) : '—'}
                </td>
              </tr>
            ))}
            {stats.length === 0 && (
              <tr>
                <td colSpan={5} className="px-5 py-8 text-center text-slate-400">No performance data yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
