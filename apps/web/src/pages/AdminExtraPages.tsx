import { useEffect, useState } from 'react';
import { api, extractErrorMessage } from '../services/api';
import { EmptyState, ErrorBanner, formatMoney, LoadingState, StatusBadge } from '../components/ui';
import { AssignMembershipModal, type AssignTargetUser } from '../components/AssignMembershipModal';
import { ConfirmActionModal, type ConfirmRequest } from '../components/ConfirmActionModal';

export function AdminPlansPage() {
  const [plans, setPlans] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  const load = () => api.get('/admin/membership-plans').then((r) => setPlans(r.data.data ?? [])).finally(() => setLoading(false));
  useEffect(() => { void load(); }, []);

  const updatePrice = (id: string, name: string, current: string) => {
    setConfirmReq({
      title: `Update Plan Price: ${name}`,
      description: 'Existing active memberships keep their original purchase snapshot. Only new purchases and renewals use this new price.',
      confirmLabel: 'Confirm Price Update',
      fields: [{ key: 'price', label: 'New Price (INR)', type: 'number', min: 1, defaultValue: current, required: true }],
      onConfirm: async (vals) => {
        setError('');
        await api.patch(`/admin/membership-plans/${id}`, { price: Number(vals.price) });
        setMsg(`Updated "${name}" price to ₹${vals.price}.`);
        await load();
      },
    });
  };

  if (loading) return <LoadingState />;
  return (
    <div className="space-y-5">
      <h1 className="font-serif text-3xl font-semibold text-forest">Membership Plans</h1>
      {error && <ErrorBanner message={error} />}
      {msg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{msg}</div>}
      <div className="grid gap-4 md:grid-cols-3">
        {plans.map((p) => (
          <div key={String(p.id)} className="card-surface p-5">
            <div className="flex items-start justify-between">
              <h3 className="font-serif text-xl font-medium text-forest">{String(p.name)}</h3>
              {Boolean(p.isSampleData) && <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-800">Sample</span>}
            </div>
            <p className="mt-2 font-serif text-2xl font-semibold text-forest">{formatMoney(p.price as string, String(p.currency))}</p>
            <p className="mt-1 text-xs text-stone-500">
              {String(p.bookingDiscountPercent)}% discount · {String(p.maxRoomsPerBooking)} max rooms · {String(p.advanceBookingWindowDays)}d window
            </p>
            <button onClick={() => updatePrice(String(p.id), String(p.name), String(p.price))} className="btn-outline mt-4 w-full py-1.5 text-xs">
              Edit Price
            </button>
          </div>
        ))}
      </div>
      <ConfirmActionModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}

export function AdminUsersPage() {
  const [users, setUsers] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [assignTarget, setAssignTarget] = useState<AssignTargetUser | null>(null);
  const [msg, setMsg] = useState('');

  const load = () =>
    api.get('/admin/users').then((r) => setUsers(r.data.data ?? [])).finally(() => setLoading(false));

  useEffect(() => {
    void load();
  }, []);

  if (loading) return <LoadingState />;
  return (
    <div className="space-y-5">
      <h1 className="font-serif text-3xl font-semibold text-forest">Users &amp; Roles</h1>
      {msg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{msg}</div>}
      <div className="card-surface overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-stone-200 bg-linen text-xs uppercase text-stone-600">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Email / Phone</th>
              <th className="px-4 py-3">Roles</th>
              <th className="px-4 py-3">Active Membership</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {users.map((u) => {
              const memberships = (u.memberships as Array<{ membershipNumber: string }>) ?? [];
              const roles = (u.roles as string[]) ?? [];
              return (
                <tr key={String(u.id)}>
                  <td className="px-4 py-2.5 font-medium text-forest">{String(u.fullName)}</td>
                  <td className="px-4 py-2.5 text-xs text-stone-600">
                    <div>{String(u.email)}</div>
                    {Boolean(u.phone) && <div className="font-mono text-[11px] text-stone-500">{String(u.phone)}</div>}
                  </td>
                  <td className="px-4 py-2.5 text-xs">{roles.join(', ')}</td>
                  <td className="px-4 py-2.5 font-mono text-xs">{memberships[0]?.membershipNumber ?? '—'}</td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      onClick={() =>
                        setAssignTarget({
                          userId: String(u.id),
                          fullName: String(u.fullName),
                          email: String(u.email),
                          roleLabel: roles.join(', '),
                        })
                      }
                      className="btn-outline py-1 text-xs"
                    >
                      {memberships[0] ? 'Assign New Plan' : 'Assign Membership'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {assignTarget && (
        <AssignMembershipModal
          target={assignTarget}
          onClose={() => setAssignTarget(null)}
          onAssigned={(membershipNumber, planName) => {
            setMsg(`Assigned ${planName} (${membershipNumber}) to ${assignTarget.fullName}.`);
            setAssignTarget(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

export function AdminBookingsPage() {
  const [bookings, setBookings] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    api.get('/admin/bookings').then((r) => setBookings(r.data.data ?? [])).finally(() => setLoading(false));
  }, []);
  if (loading) return <LoadingState />;
  return (
    <div className="space-y-5">
      <h1 className="font-serif text-3xl font-semibold text-forest">All Platform Bookings</h1>
      {bookings.length === 0 ? (
        <EmptyState title="No bookings yet" description="Confirmed, held, special, and cancelled bookings across all properties appear here." />
      ) : (
        <div className="space-y-3">
          {bookings.map((b) => (
            <div key={String(b.id)} className="card-surface flex flex-wrap items-center justify-between gap-4 p-4">
              <div>
                <p className="font-mono text-xs text-stone-500">{String(b.bookingCode)} · {String(b.bookingType).replace(/_/g, ' ')}</p>
                <p className="font-medium text-forest">{String((b.property as { name: string })?.name)} — {String((b.user as { fullName: string })?.fullName)}</p>
                <p className="text-xs text-stone-600">{String(b.checkInDate).slice(0, 10)} → {String(b.checkOutDate).slice(0, 10)}</p>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-semibold text-forest">{formatMoney((b.priceSnapshot as { totalAmount?: string } | undefined)?.totalAmount)}</span>
                <StatusBadge status={String(b.status)} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function AdminPaymentsPage() {
  const [payments, setPayments] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  const load = () => api.get('/admin/payments').then((r) => setPayments(r.data.data ?? [])).finally(() => setLoading(false));
  useEffect(() => { void load(); }, []);

  const issueRefund = (paymentId: string, ref: string, maxAmt: string) => {
    setConfirmReq({
      title: `Issue Refund: ${ref}`,
      description: `Refund up to ${maxAmt}. This posts an immutable reversal entry in the financial ledger.`,
      confirmLabel: 'Confirm Refund',
      variant: 'danger',
      fields: [
        { key: 'amount', label: `Refund Amount (max ${maxAmt})`, type: 'number', min: 1, max: Number(maxAmt), defaultValue: maxAmt, required: true },
        { key: 'reason', label: 'Refund Reason', type: 'textarea', required: true, placeholder: 'Enter refund justification...' },
      ],
      onConfirm: async (vals) => {
        setError('');
        await api.post('/payments/refunds', { paymentId, amount: Number(vals.amount), reason: vals.reason });
        setMsg(`Refund of ₹${vals.amount} processed for ${ref} and posted to ledger.`);
        await load();
      },
    });
  };

  if (loading) return <LoadingState />;
  return (
    <div className="space-y-5">
      <h1 className="font-serif text-3xl font-semibold text-forest">Payments &amp; Refunds</h1>
      {error && <ErrorBanner message={error} />}
      {msg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{msg}</div>}
      {payments.length === 0 ? (
        <EmptyState title="No payment records yet" description="Membership, booking, and event payment attempts appear here." />
      ) : (
        <div className="space-y-3">
          {payments.map((p) => (
            <div key={String(p.id)} className="card-surface flex flex-wrap items-center justify-between gap-4 p-4">
              <div>
                <p className="font-mono text-xs text-stone-500">{String(p.paymentReference)} · {String(p.purpose).replace(/_/g, ' ')}</p>
                <p className="text-sm text-stone-700">{String((p.user as { email?: string })?.email ?? '')}</p>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-semibold text-forest">{formatMoney(p.amount as string, String(p.currency))}</span>
                <StatusBadge status={String(p.status)} />
                {['SUCCESS', 'PARTIALLY_REFUNDED'].includes(String(p.status)) && (
                  <button onClick={() => issueRefund(String(p.id), String(p.paymentReference), String(p.amount))} className="btn-outline py-1 text-xs text-rose-700">Refund</button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <ConfirmActionModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}

export function AdminSettlementsPage() {
  const [settlements, setSettlements] = useState<Array<Record<string, unknown>>>([]);
  const [owners, setOwners] = useState<Array<{ id: string; businessName?: string; user: { fullName: string } }>>([]);
  const [form, setForm] = useState({ ownerId: '', periodStart: '', periodEnd: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  const load = () =>
    Promise.all([
      api.get('/admin/settlements').then((r) => setSettlements(r.data.data ?? [])),
      api.get('/admin/owners').then((r) => {
        const list = r.data.data ?? [];
        setOwners(list);
        if (list[0]) setForm((f) => (f.ownerId ? f : { ...f, ownerId: list[0].id }));
      }),
    ]).finally(() => setLoading(false));

  useEffect(() => { void load(); }, []);

  const generate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      const r = await api.post('/admin/settlements/generate', form);
      setMsg(`Settlement ${r.data.data.settlementReference} generated (${formatMoney(r.data.data.netPayable)} net payable).`);
      await load();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const markPaid = (id: string, ref: string) => {
    setConfirmReq({
      title: `Mark Settlement Paid: ${ref}`,
      description: 'Confirm bank / aggregator payout reference before posting this payout entry to the append-only ledger.',
      confirmLabel: 'Confirm Mark Paid',
      fields: [{ key: 'providerRef', label: 'Bank / Aggregator Payout Reference', type: 'text', required: true, placeholder: 'UTR / Payout Ref...' }],
      onConfirm: async (vals) => {
        setError('');
        await api.post(`/admin/settlements/${id}/mark-paid`, { providerRef: vals.providerRef });
        setMsg(`Settlement ${ref} marked PAID and posted to ledger.`);
        await load();
      },
    });
  };

  if (loading) return <LoadingState />;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-serif text-3xl font-semibold text-forest">Third-Party Owner Settlements</h1>
        <button
          onClick={async () => {
            const res = await api.get('/admin/reports/ledger.csv', { responseType: 'blob' });
            const url = URL.createObjectURL(new Blob([res.data], { type: 'text/csv;charset=utf-8' }));
            const a = document.createElement('a');
            a.href = url;
            a.download = 'brindhavan-ledger.csv';
            a.click();
            URL.revokeObjectURL(url);
          }}
          className="btn-outline py-2 text-xs"
        >
          Export Ledger CSV
        </button>
      </div>
      {error && <ErrorBanner message={error} />}
      {msg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{msg}</div>}

      <form onSubmit={generate} className="card-surface grid gap-3 p-5 sm:grid-cols-4">
        <select value={form.ownerId} onChange={(e) => setForm({ ...form, ownerId: e.target.value })} className="input-field" required>
          {owners.map((o) => <option key={o.id} value={o.id}>{o.businessName || o.user.fullName}</option>)}
        </select>
        <input type="date" value={form.periodStart} onChange={(e) => setForm({ ...form, periodStart: e.target.value })} className="input-field" required />
        <input type="date" value={form.periodEnd} onChange={(e) => setForm({ ...form, periodEnd: e.target.value })} className="input-field" required />
        <button type="submit" className="btn-primary">Generate Statement</button>
      </form>

      {settlements.length === 0 ? (
        <EmptyState title="No settlements yet" description="Brindhavan-owned properties are excluded automatically; only third-party bookings generate owner payouts." />
      ) : (
        <div className="space-y-3">
          {settlements.map((s) => (
            <div key={String(s.id)} className="card-surface flex flex-wrap items-center justify-between gap-4 p-4">
              <div>
                <p className="font-mono text-xs text-stone-500">{String(s.settlementReference)}</p>
                <p className="text-sm text-stone-700">Gross {formatMoney(s.grossAmount as string)} · Commission {formatMoney(s.commissionAmount as string)}</p>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-semibold text-forest">Net {formatMoney(s.netPayable as string)}</span>
                <StatusBadge status={String(s.status)} />
                {s.status !== 'PAID' && (
                  <button onClick={() => markPaid(String(s.id), String(s.settlementReference))} className="btn-primary py-1.5 text-xs">Mark Paid</button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <ConfirmActionModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}

export function AdminSettingsPage() {
  const [settings, setSettings] = useState<Array<{ key: string; valueJson: unknown; category: string; description: string; isSampleData: boolean }>>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  const load = () => api.get('/admin/settings').then((r) => setSettings(r.data.data ?? [])).finally(() => setLoading(false));
  useEffect(() => { void load(); }, []);

  const editSetting = (key: string, description: string, currentVal: unknown) => {
    setConfirmReq({
      title: `Update Setting: ${key}`,
      description,
      confirmLabel: 'Confirm Setting Update',
      variant: 'warning',
      fields: [{ key: 'rawJson', label: 'JSON Value', type: 'text', defaultValue: JSON.stringify(currentVal), required: true }],
      onConfirm: async (vals) => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(vals.rawJson);
        } catch {
          throw new Error('Value must be valid JSON (e.g. true, false, 15, or "INR").');
        }
        await api.patch(`/admin/settings/${key}`, { valueJson: parsed });
        setMsg(`Updated setting ${key}.`);
        await load();
      },
    });
  };

  if (loading) return <LoadingState />;
  return (
    <div className="space-y-5">
      <h1 className="font-serif text-3xl font-semibold text-forest">Configurable Platform Settings</h1>
      {msg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{msg}</div>}
      <div className="space-y-2.5">
        {settings.map((s) => (
          <div key={s.key} className="card-surface flex flex-wrap items-center justify-between gap-4 p-4">
            <div>
              <p className="font-mono text-xs font-semibold text-forest">{s.key} {s.isSampleData && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-800">SAMPLE</span>}</p>
              <p className="text-xs text-stone-600">{s.description}</p>
            </div>
            <div className="flex items-center gap-3">
              <code className="rounded bg-linen px-2.5 py-1 text-xs">{JSON.stringify(s.valueJson)}</code>
              <button onClick={() => editSetting(s.key, s.description, s.valueJson)} className="btn-outline py-1 text-xs">Edit</button>
            </div>
          </div>
        ))}
      </div>
      <ConfirmActionModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}
