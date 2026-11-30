'use client';

import { useCallback, useEffect, useState } from 'react';
import Navbar from '../components/Navbar';
import { authApi, fleetApi, carWashApi, customersApi } from '../lib/api';
import { toast } from 'sonner';

export default function CarWashCheckIn() {
  const [user, setUser] = useState<any>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [selectedVehicle, setSelectedVehicle] = useState<any>(null);
  const [services, setServices] = useState<any[]>([]);
  const [selectedService, setSelectedService] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [showNewVehicleForm, setShowNewVehicleForm] = useState(false);
  const [customers, setCustomers] = useState<any[]>([]);

  useEffect(() => {
    authApi.me().then(r => setUser(r.data)).catch(() => {});
    carWashApi.getServices().then(r => setServices(r.data)).catch(e => toast.error('Failed to load services'));
    customersApi.getAll().then(r => setCustomers(r.data)).catch(() => {});
  }, []);

  const handleSearch = async () => {
    if (!searchQuery.trim()) return;
    setLoading(true);
    try {
      const { data } = await fleetApi.search(searchQuery);
      setSearchResults(data);
      if (data.length === 0) {
        toast.info('No vehicle found. You can register a new one.');
      }
    } catch (e) {
      toast.error('Search failed');
    } finally {
      setLoading(false);
    }
  };

  const handleCheckIn = async () => {
    if (!selectedVehicle || !selectedService) {
      toast.error('Select a vehicle and a service');
      return;
    }
    setLoading(true);
    try {
      await carWashApi.checkIn({
        vehicleId: selectedVehicle.id,
        serviceId: selectedService.id,
        customerId: selectedVehicle.customer_id,
        locationId: user?.locationIds?.[0]
      });
      toast.success('Vehicle checked in successfully!');
      setSelectedVehicle(null);
      setSelectedService(null);
      setSearchQuery('');
      setSearchResults([]);
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Check-in failed');
    } finally {
      setLoading(false);
    }
  };

  const registerVehicle = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const payload = {
      registrationNo: String(form.get('registrationNo')).toUpperCase(),
      make: form.get('make'),
      model: form.get('model'),
      color: form.get('color'),
      category: form.get('category'),
      customerId: form.get('customerId') ? Number(form.get('customerId')) : null
    };

    setLoading(true);
    try {
      const { data } = await fleetApi.create('vehicles', payload);
      toast.success('Vehicle registered');
      setSelectedVehicle(data);
      setShowNewVehicleForm(false);
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Failed to register vehicle');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <Navbar user={user} />
      <main className="mx-auto max-w-4xl px-4 py-8">
        <h1 className="text-3xl font-bold mb-8 text-center">Vehicle Check-In</h1>

        {!selectedVehicle && !showNewVehicleForm && (
          <div className="bg-white p-6 rounded-lg shadow-md mb-8">
            <h2 className="text-xl font-semibold mb-4">Step 1: Find Vehicle</h2>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Registration number, phone, or name..."
                className="flex-1 border rounded-lg px-4 py-3 text-lg"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleSearch()}
              />
              <button
                onClick={handleSearch}
                disabled={loading}
                className="bg-blue-600 text-white px-6 py-3 rounded-lg font-semibold hover:bg-blue-700 transition"
              >
                {loading ? 'Searching...' : 'Search'}
              </button>
            </div>

            {searchResults.length > 0 && (
              <div className="mt-6 space-y-3">
                {searchResults.map(v => (
                  <button
                    key={v.id}
                    onClick={() => setSelectedVehicle(v)}
                    className="w-full flex justify-between items-center p-4 border rounded-lg hover:bg-gray-50 transition"
                  >
                    <div>
                      <span className="text-xl font-bold">{v.registration_no}</span>
                      <span className="ml-3 text-gray-600">{v.make} {v.model} ({v.color || 'No color'})</span>
                    </div>
                    <div className="text-right">
                      <div className="font-medium">{v.customer_name || 'Walk-in'}</div>
                      <div className="text-sm text-gray-500">{v.customer_phone || ''}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
            
            <div className="mt-6 pt-6 border-t text-center">
              <button
                onClick={() => setShowNewVehicleForm(true)}
                className="text-blue-600 font-medium hover:underline"
              >
                + Register New Vehicle
              </button>
            </div>
          </div>
        )}

        {showNewVehicleForm && (
          <div className="bg-white p-6 rounded-lg shadow-md mb-8">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-xl font-semibold">Step 1: Register New Vehicle</h2>
              <button onClick={() => setShowNewVehicleForm(false)} className="text-gray-500">Cancel</button>
            </div>
            <form onSubmit={registerVehicle} className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium mb-1">Registration Number *</label>
                <input name="registrationNo" required className="w-full border rounded-lg px-3 py-2" placeholder="e.g. KAA 123A" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Make *</label>
                <input name="make" required className="w-full border rounded-lg px-3 py-2" placeholder="e.g. Toyota" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Model *</label>
                <input name="model" required className="w-full border rounded-lg px-3 py-2" placeholder="e.g. Corolla" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Color</label>
                <input name="color" className="w-full border rounded-lg px-3 py-2" placeholder="e.g. White" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Category</label>
                <select name="category" className="w-full border rounded-lg px-3 py-2">
                  <option value="Saloon">Saloon</option>
                  <option value="SUV">SUV</option>
                  <option value="Pickup">Pickup</option>
                  <option value="Van">Van</option>
                  <option value="Motorcycle">Motorcycle</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Customer</label>
                <select name="customerId" className="w-full border rounded-lg px-3 py-2">
                  <option value="">Walk-in Customer</option>
                  {customers.map(c => <option key={c.id} value={c.id}>{c.name} ({c.phone || 'No phone'})</option>)}
                </select>
              </div>
              <div className="md:col-span-2 mt-4">
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full bg-green-600 text-white py-3 rounded-lg font-bold hover:bg-green-700 transition"
                >
                  {loading ? 'Registering...' : 'Register and Continue'}
                </button>
              </div>
            </form>
          </div>
        )}

        {selectedVehicle && (
          <div className="bg-white p-6 rounded-lg shadow-md">
            <div className="flex justify-between items-start mb-6">
              <div>
                <h2 className="text-xl font-semibold mb-1">Step 2: Select Service</h2>
                <div className="flex items-center gap-2">
                  <span className="text-2xl font-black">{selectedVehicle.registration_no}</span>
                  <span className="text-gray-600">{selectedVehicle.make} {selectedVehicle.model}</span>
                </div>
              </div>
              <button
                onClick={() => setSelectedVehicle(null)}
                className="text-sm text-blue-600 hover:underline"
              >
                Change Vehicle
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
              {services.map(s => (
                <button
                  key={s.id}
                  onClick={() => setSelectedService(s)}
                  className={`p-4 border-2 rounded-xl text-left transition ${
                    selectedService?.id === s.id ? 'border-blue-600 bg-blue-50' : 'border-gray-200 hover:border-blue-300'
                  }`}
                >
                  <div className="font-bold text-lg">{s.name}</div>
                  <div className="text-sm text-gray-500 mb-2">{s.description || 'Professional car wash service'}</div>
                  <div className="text-xl font-black text-blue-700">KES {Number(s.base_price).toLocaleString()}</div>
                </button>
              ))}
            </div>

            <button
              onClick={handleCheckIn}
              disabled={loading || !selectedService}
              className="w-full bg-blue-600 text-white py-4 rounded-xl font-black text-xl shadow-lg hover:bg-blue-700 disabled:bg-gray-300 transition"
            >
              {loading ? 'Checking in...' : 'FINISH CHECK-IN'}
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
