'use client';

import { useCallback, useEffect, useState } from 'react';
import Navbar from '../components/Navbar';
import { authApi, carWashApi } from '../lib/api';
import { toast } from 'sonner';

export default function CarWashQueue() {
  const [user, setUser] = useState<any>(null);
  const [queue, setQueue] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const loadQueue = useCallback(async () => {
    try {
      const { data } = await carWashApi.getQueue();
      setQueue(data);
    } catch (e) {
      toast.error('Failed to load queue');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    authApi.me().then(r => setUser(r.data)).catch(() => {});
    loadQueue();
    const interval = setInterval(loadQueue, 30000);
    return () => clearInterval(interval);
  }, [loadQueue]);

  const updateStatus = async (id: number, status: string) => {
    try {
      await carWashApi.updateStatus(id, status);
      toast.success(`Status updated to ${status}`);
      loadQueue();
    } catch (e) {
      toast.error('Failed to update status');
    }
  };

  const processPayment = async (id: number, method: string) => {
    try {
      await carWashApi.pay(id, { paymentMethod: method });
      toast.success('Payment recorded');
      loadQueue();
    } catch (e) {
      toast.error('Payment failed');
    }
  };

  const getStatusColor = (status: string) => {
    const colors: any = {
      arrived: 'bg-gray-100 text-gray-800',
      awaiting_payment: 'bg-yellow-100 text-yellow-800',
      waiting: 'bg-blue-100 text-blue-800',
      washing: 'bg-indigo-100 text-indigo-800',
      detailing: 'bg-purple-100 text-purple-800',
      quality_inspection: 'bg-orange-100 text-orange-800',
      ready_for_collection: 'bg-green-100 text-green-800',
    };
    return colors[status] || 'bg-gray-100 text-gray-800';
  };

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <Navbar user={user} />
      <main className="mx-auto max-w-7xl px-4 py-8">
        <div className="flex justify-between items-center mb-8">
          <h1 className="text-3xl font-bold">Live Wash Queue</h1>
          <button onClick={loadQueue} className="text-blue-600 hover:underline">Refresh</button>
        </div>

        {loading ? (
          <div className="text-center py-12">Loading queue...</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {queue.map(order => (
              <div key={order.id} className="bg-white rounded-xl shadow-md overflow-hidden border border-gray-200">
                <div className="p-5">
                  <div className="flex justify-between items-start mb-4">
                    <div>
                      <div className="text-2xl font-black">{order.registration_no}</div>
                      <div className="text-sm text-gray-500">{order.make} {order.model}</div>
                    </div>
                    <span className={`px-3 py-1 rounded-full text-xs font-bold uppercase ${getStatusColor(order.status)}`}>
                      {order.status.replace(/_/g, ' ')}
                    </span>
                  </div>

                  <div className="space-y-2 mb-6 text-sm">
                    <div className="flex justify-between">
                      <span className="text-gray-500">Service:</span>
                      <span className="font-medium">{order.service_name}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-500">Customer:</span>
                      <span className="font-medium">{order.customer_name || 'Walk-in'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-500">Wait Time:</span>
                      <span className="font-medium">{Math.floor((new Date().getTime() - new Date(order.arrival_time).getTime()) / 60000)} mins</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-500">Payment:</span>
                      <span className={`font-bold ${order.payment_status === 'paid' ? 'text-green-600' : 'text-red-600'}`}>
                        {order.payment_status.toUpperCase()}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider">Update Status</label>
                    <select
                      className="w-full border rounded-lg px-3 py-2 text-sm bg-gray-50"
                      value={order.status}
                      onChange={(e) => updateStatus(order.id, e.target.value)}
                    >
                      <option value="arrived">Arrived</option>
                      <option value="awaiting_payment">Awaiting Payment</option>
                      <option value="waiting">Waiting</option>
                      <option value="washing">Washing</option>
                      <option value="detailing">Detailing</option>
                      <option value="quality_inspection">Quality Inspection</option>
                      <option value="ready_for_collection">Ready for Collection</option>
                      <option value="completed">Completed (Remove from Queue)</option>
                    </select>

                    {order.payment_status !== 'paid' && (
                      <div className="pt-3 border-t">
                        <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">Record Payment (KES {Number(order.total_amount).toLocaleString()})</label>
                        <div className="grid grid-cols-2 gap-2">
                          <button onClick={() => processPayment(order.id, 'cash')} className="bg-green-600 text-white py-2 rounded-lg text-sm font-bold">Cash</button>
                          <button onClick={() => processPayment(order.id, 'mpesa')} className="bg-green-700 text-white py-2 rounded-lg text-sm font-bold">M-Pesa</button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
            {queue.length === 0 && (
              <div className="col-span-full text-center py-20 bg-white rounded-xl border-2 border-dashed border-gray-300 text-gray-500">
                No active vehicles in the queue.
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
