'use client';

import React from 'react';
import { Clock, User } from 'lucide-react';

type AuditLog = {
  id: number;
  action: string;
  changes: any;
  user_name?: string;
  created_at: string;
};

const fmtDate = (v?: string) => v ? new Date(v.replace(' ', 'T')).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';

export default function LeadAudit({ logs }: { logs: AuditLog[] }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="font-semibold text-slate-900">History & Audit Trail</h2>
      <p className="mt-1 text-sm text-slate-500">Track every change and stage progression for this lead.</p>
      
      <div className="mt-6 space-y-6">
        {logs.map((log) => (
          <div key={log.id} className="relative pl-6 before:absolute before:left-0 before:top-2 before:h-full before:w-px before:bg-slate-100 last:before:hidden">
            <div className="absolute left-[-4px] top-1.5 h-2 w-2 rounded-full bg-slate-300" />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">{log.action.replace('_', ' ')}</span>
              <span className="flex items-center gap-1 text-[11px] text-slate-400">
                <Clock size={10} /> {fmtDate(log.created_at)}
              </span>
            </div>
            
            <div className="mt-1 flex items-center gap-1.5 text-sm font-medium text-slate-700">
              <User size={12} className="text-slate-400" /> {log.user_name || 'System'}
            </div>
            
            {log.changes && Object.keys(log.changes).length > 0 && (
              <div className="mt-2 space-y-1">
                {Object.entries(log.changes).map(([key, value]: [string, any]) => (
                  <div key={key} className="text-xs text-slate-600">
                    <span className="font-semibold capitalize text-slate-500">{key.replace('_', ' ')}:</span>
                    {value && typeof value === 'object' && 'from' in value ? (
                      <span className="ml-1">
                        <span className="text-rose-600 line-through decoration-rose-300">{String(value.from || 'none')}</span>
                        <span className="mx-1 text-slate-400">→</span>
                        <span className="text-emerald-700">{String(value.to || 'none')}</span>
                      </span>
                    ) : (
                      <span className="ml-1 text-slate-700">{String(value)}</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
        {logs.length === 0 && (
          <p className="py-4 text-center text-sm text-slate-400">No history recorded yet.</p>
        )}
      </div>
    </section>
  );
}
