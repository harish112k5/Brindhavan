import { useState } from 'react';
import { api, extractErrorMessage } from '../services/api';
import { ErrorBanner } from '../components/ui';

export function SupportPage() {
  const [form, setForm] = useState({ fullName: '', phone: '', email: '', topic: 'Membership Enquiry', message: '' });
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.post('/support/callbacks', form);
      setSubmitted(true);
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-14 sm:px-6 lg:px-8">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brass-dark">Concierge Desk</p>
      <h1 className="mt-1 font-serif text-4xl font-semibold text-forest">Request a Callback</h1>
      <p className="mt-2 text-sm text-stone-600">Have questions about membership plans, partner onboarding, or upcoming events? Our desk will reach out.</p>

      {error && <div className="mt-5"><ErrorBanner message={error} /></div>}
      {submitted ? (
        <div className="mt-8 rounded-xl border border-emerald-200 bg-emerald-50 p-6 text-emerald-900">
          <h3 className="font-serif text-xl font-medium">Callback Request Received</h3>
          <p className="mt-1 text-sm">Thank you! Our Brindhavan concierge staff will contact you shortly.</p>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="card-surface mt-8 space-y-4 p-7">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">Full Name</label>
              <input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="input-field" required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">Mobile Number</label>
              <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="input-field" required />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">Email (optional)</label>
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">Topic</label>
              <input value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })} className="input-field" required />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">Message</label>
            <textarea rows={4} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} className="input-field" />
          </div>
          <button type="submit" className="btn-primary">Submit Request</button>
        </form>
      )}
    </div>
  );
}
