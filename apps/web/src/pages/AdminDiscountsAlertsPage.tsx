import { useEffect, useState } from 'react';
import { api, extractErrorMessage } from '../services/api';
import { EmptyState, ErrorBanner, formatMoney, LoadingState, StatusBadge } from '../components/ui';
import { ConfirmActionModal, type ConfirmRequest } from '../components/ConfirmActionModal';

export function AdminDiscountsPage() {
  const [campaigns, setCampaigns] = useState<Array<Record<string, unknown>>>([]);
  const [form, setForm] = useState({
    code: '',
    name: '',
    discountType: 'PERCENT',
    discountValue: 10,
    maxDiscountAmount: 2000,
    minNights: 1,
    stayDateFrom: '',
    stayDateTo: '',
    bookingDateTo: '',
    stackableWithMembership: false,
  });
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  const load = () => api.get('/discounts').then((r) => setCampaigns(r.data.data ?? [])).finally(() => setLoading(false));
  useEffect(() => { void load(); }, []);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      await api.post('/discounts', {
        ...form,
        discountValue: Number(form.discountValue),
        maxDiscountAmount: form.maxDiscountAmount ? Number(form.maxDiscountAmount) : null,
        minNights: Number(form.minNights),
      });
      setMsg(`Promo campaign ${form.code.toUpperCase()} created.`);
      setForm((f) => ({ ...f, code: '', name: '' }));
      await load();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  if (loading) return <LoadingState />;
  return (
    <div className="space-y-6">
      <h1 className="font-serif text-3xl font-semibold text-forest">Seasonal Discount Campaigns &amp; Promo Codes</h1>
      {error && <ErrorBanner message={error} />}
      {msg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{msg}</div>}

      <form onSubmit={create} className="card-surface grid gap-3 p-5 sm:grid-cols-3">
        <input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="PROMO CODE (e.g. FESTIVE15)" className="input-field" required />
        <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Campaign Name" className="input-field" required />
        <select value={form.discountType} onChange={(e) => setForm({ ...form, discountType: e.target.value })} className="input-field">
          <option value="PERCENT">Percentage (%)</option>
          <option value="FLAT">Flat Amount (₹)</option>
        </select>
        <input type="number" min={1} value={form.discountValue} onChange={(e) => setForm({ ...form, discountValue: Number(e.target.value) })} placeholder="Discount Value" className="input-field" required />
        <input type="number" min={0} value={form.maxDiscountAmount} onChange={(e) => setForm({ ...form, maxDiscountAmount: Number(e.target.value) })} placeholder="Max Discount Cap (₹)" className="input-field" />
        <input type="number" min={1} value={form.minNights} onChange={(e) => setForm({ ...form, minNights: Number(e.target.value) })} placeholder="Min Nights" className="input-field" required />
        <div>
          <label className="mb-1 block text-[11px] text-stone-500">Stay From</label>
          <input type="date" value={form.stayDateFrom} onChange={(e) => setForm({ ...form, stayDateFrom: e.target.value })} className="input-field" required />
        </div>
        <div>
          <label className="mb-1 block text-[11px] text-stone-500">Stay To</label>
          <input type="date" value={form.stayDateTo} onChange={(e) => setForm({ ...form, stayDateTo: e.target.value })} className="input-field" required />
        </div>
        <div>
          <label className="mb-1 block text-[11px] text-stone-500">Book By</label>
          <input type="date" value={form.bookingDateTo} onChange={(e) => setForm({ ...form, bookingDateTo: e.target.value })} className="input-field" required />
        </div>
        <label className="flex items-center gap-2 text-xs text-stone-700 sm:col-span-2">
          <input type="checkbox" checked={form.stackableWithMembership} onChange={(e) => setForm({ ...form, stackableWithMembership: e.target.checked })} />
          Stackable with active membership discount
        </label>
        <button type="submit" className="btn-primary py-2 text-xs">Create Campaign</button>
      </form>

      {campaigns.length === 0 ? (
        <EmptyState title="No seasonal campaigns" description="Create festive or weekday promo codes above." />
      ) : (
        <div className="space-y-3">
          {campaigns.map((c) => (
            <div key={String(c.id)} className="card-surface flex flex-wrap items-center justify-between gap-4 p-4">
              <div>
                <p className="font-mono text-xs font-semibold text-brass-dark">{String(c.code)}</p>
                <p className="font-medium text-forest">{String(c.name)}</p>
                <p className="text-xs text-stone-500">
                  {String(c.discountType) === 'PERCENT' ? `${String(c.discountValue)}%` : formatMoney(c.discountValue as string)} off · Stay {String(c.stayDateFrom).slice(0, 10)} → {String(c.stayDateTo).slice(0, 10)} · Used {String(c.usageCount)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={String(c.status)} />
                <button
                  onClick={() => {
                    const nextStatus = c.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
                    setConfirmReq({
                      title: `${nextStatus === 'ACTIVE' ? 'Activate' : 'Pause'} Campaign: ${String(c.code)}`,
                      description: `Change promo code "${String(c.code)}" (${String(c.name)}) status to ${nextStatus}?`,
                      confirmLabel: nextStatus === 'ACTIVE' ? 'Confirm Activate' : 'Confirm Pause',
                      variant: nextStatus === 'ACTIVE' ? 'primary' : 'warning',
                      onConfirm: async () => {
                        await api.patch(`/discounts/${c.id}`, { status: nextStatus });
                        setMsg(`Campaign ${String(c.code)} is now ${nextStatus}.`);
                        await load();
                      },
                    });
                  }}
                  className="btn-outline py-1 text-xs"
                >
                  {c.status === 'ACTIVE' ? 'Pause' : 'Activate'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      <ConfirmActionModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}

export function AdminAlertsPage() {
  const [data, setData] = useState<{ alerts: Array<Record<string, unknown>>; securityEvents: Array<Record<string, unknown>> }>({ alerts: [], securityEvents: [] });
  const [loading, setLoading] = useState(true);
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  const load = () => api.get('/admin/alerts').then((r) => setData(r.data.data)).finally(() => setLoading(false));
  useEffect(() => { void load(); }, []);

  if (loading) return <LoadingState />;
  return (
    <div className="space-y-8">
      <h1 className="font-serif text-3xl font-semibold text-forest">System Alerts &amp; Security Events</h1>

      <section className="space-y-3">
        <h2 className="font-serif text-2xl font-medium text-forest">Operational Alerts ({data.alerts.length})</h2>
        {data.alerts.length === 0 ? (
          <EmptyState title="All clear" description="No operational or payment alerts logged." />
        ) : (
          data.alerts.map((a) => (
            <div key={String(a.id)} className="card-surface flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
              <div>
                <p className="font-mono text-xs text-stone-500">{String(a.alertType)} · {String(a.source)}</p>
                <p className="text-forest">{String(a.message)}</p>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={String(a.status)} />
                {a.status !== 'RESOLVED' && (
                  <button
                    onClick={() =>
                      setConfirmReq({
                        title: `Resolve Alert: ${String(a.alertType)}`,
                        description: String(a.message),
                        confirmLabel: 'Confirm Resolve',
                        onConfirm: async () => {
                          await api.patch(`/admin/alerts/${a.id}/resolve`, { status: 'RESOLVED' });
                          await load();
                        },
                      })
                    }
                    className="btn-primary py-1 text-xs"
                  >
                    Resolve
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-serif text-2xl font-medium text-forest">Security Events ({data.securityEvents.length})</h2>
        {data.securityEvents.length === 0 ? (
          <EmptyState title="Zero security events" description="IDOR attempts, forged webhooks, and anomalous actions are recorded here automatically." />
        ) : (
          data.securityEvents.map((ev) => (
            <div key={String(ev.id)} className="card-surface flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
              <div>
                <p className="font-mono text-xs text-rose-700">{String(ev.eventType)} · {String(ev.severity)}</p>
                <p className="text-stone-700">{String(ev.description)}</p>
              </div>
              <span className="text-xs text-stone-500">{new Date(String(ev.createdAt)).toLocaleString()}</span>
            </div>
          ))
        )}
      </section>
      <ConfirmActionModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}
