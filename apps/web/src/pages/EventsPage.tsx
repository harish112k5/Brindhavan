import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import type { RootState } from '../store';
import { api, extractErrorMessage } from '../services/api';
import { ErrorBanner } from '../components/ui';

export function EventsPage() {
  const user = useSelector((s: RootState) => s.auth.user);
  const navigate = useNavigate();
  const [venues, setVenues] = useState<{ id: string; name: string; city: string }[]>([]);
  const [form, setForm] = useState({
    propertyId: '',
    eventType: 'WEDDING',
    eventDate: '',
    startTime: '10:00',
    endTime: '22:00',
    expectedGuests: 100,
    cateringRequired: true,
    decorationRequired: true,
    instructions: '',
  });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    api.get('/properties?supportsEvents=true').then((r) => {
      const list = r.data.data ?? [];
      setVenues(list);
      if (list[0]) setForm((f) => ({ ...f, propertyId: list[0].id }));
    }).catch(() => {});
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return navigate('/login');
    setError('');
    setSuccess('');
    try {
      const res = await api.post('/events/requests', form);
      setSuccess(`Event request ${res.data.data.requestCode} submitted. Our team will coordinate with the venue and send a versioned quotation.`);
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-14 sm:px-6 lg:px-8">
      <div className="mb-10 max-w-2xl">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brass-dark">Celebrations &amp; Functions</p>
        <h1 className="mt-1 font-serif text-4xl font-semibold text-forest">Event Booking Enquiries</h1>
        <p className="mt-3 text-sm text-stone-600">
          Beach parties, weddings, receptions, traditional functions, and temple-related gatherings. Active event-eligible membership required to submit an event request.
        </p>
      </div>

      {error && <div className="mb-6"><ErrorBanner message={error} /></div>}
      {success && <div className="mb-6 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{success}</div>}

      <form onSubmit={submit} className="card-surface grid gap-5 p-7 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-medium text-stone-700">Preferred Venue</label>
          <select value={form.propertyId} onChange={(e) => setForm({ ...form, propertyId: e.target.value })} className="input-field" required>
            {venues.map((v) => <option key={v.id} value={v.id}>{v.name} ({v.city})</option>)}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-stone-700">Event Type</label>
          <select value={form.eventType} onChange={(e) => setForm({ ...form, eventType: e.target.value })} className="input-field">
            <option value="WEDDING">Wedding</option>
            <option value="RECEPTION">Reception</option>
            <option value="BEACH_PARTY">Beach Party</option>
            <option value="TRADITIONAL_FUNCTION">Traditional Function</option>
            <option value="TEMPLE_EVENT">Temple Event</option>
            <option value="PRIVATE_PARTY">Private Party</option>
            <option value="GROUP_CELEBRATION">Group Celebration</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-stone-700">Event Date</label>
          <input type="date" value={form.eventDate} onChange={(e) => setForm({ ...form, eventDate: e.target.value })} className="input-field" required />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-stone-700">Expected Guests</label>
          <input type="number" min={1} value={form.expectedGuests} onChange={(e) => setForm({ ...form, expectedGuests: Number(e.target.value) })} className="input-field" required />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-stone-700">Start Time</label>
          <input type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} className="input-field" />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-stone-700">End Time</label>
          <input type="time" value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} className="input-field" />
        </div>
        <div className="flex items-center gap-6 sm:col-span-2">
          <label className="flex items-center gap-2 text-sm text-stone-700">
            <input type="checkbox" checked={form.cateringRequired} onChange={(e) => setForm({ ...form, cateringRequired: e.target.checked })} /> Catering Required
          </label>
          <label className="flex items-center gap-2 text-sm text-stone-700">
            <input type="checkbox" checked={form.decorationRequired} onChange={(e) => setForm({ ...form, decorationRequired: e.target.checked })} /> Decoration Required
          </label>
        </div>
        <div className="sm:col-span-2">
          <label className="mb-1 block text-xs font-medium text-stone-700">Special Instructions</label>
          <textarea rows={3} value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} className="input-field" placeholder="Describe venue setup, accommodation needs, dining preferences..." />
        </div>
        <div className="flex items-center justify-between gap-4 sm:col-span-2">
          {!user && <Link to="/memberships" className="text-sm font-medium text-brass-dark hover:underline">Need a membership first?</Link>}
          <button type="submit" className="btn-primary ml-auto">{user ? 'Submit Event Request' : 'Sign In to Request'}</button>
        </div>
      </form>
    </div>
  );
}
