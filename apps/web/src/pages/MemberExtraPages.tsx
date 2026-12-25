import { useEffect, useState } from 'react';
import { api, extractErrorMessage } from '../services/api';
import { EmptyState, ErrorBanner, formatMoney, LoadingState, StatusBadge } from '../components/ui';
import { ConfirmActionModal, type ConfirmRequest } from '../components/ConfirmActionModal';
import { AvailabilityMonthCalendar } from '../components/AvailabilityMonthCalendar';

interface PropOption {
  id: string;
  name: string;
  city: string;
  roomTypes?: { id: string; name: string }[];
}

export function MemberSpecialRequestsPage() {
  const [requests, setRequests] = useState<Array<Record<string, unknown>>>([]);
  const [properties, setProperties] = useState<PropOption[]>([]);
  const [selectedRoomTypeId, setSelectedRoomTypeId] = useState('');
  const [liveAvail, setLiveAvail] = useState<{
    entirePropertyAvailable: boolean;
    totalAvailableUnits: number;
    totalUnits: number;
  } | null>(null);
  const [form, setForm] = useState({
    propertyId: '',
    checkInDate: '',
    checkOutDate: '',
    requestType: 'BULK_ROOM',
    requestedRooms: 6,
    expectedGuests: 16,
    requirements: '',
    budgetRange: '',
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  const load = () =>
    Promise.all([
      api.get('/special-requests/me').then((r) => setRequests(r.data.data ?? [])),
      api.get('/properties?limit=50').then((r) => {
        const list = r.data.data ?? [];
        setProperties(list);
        if (list[0]) setForm((f) => (f.propertyId ? f : { ...f, propertyId: list[0].id }));
      }),
    ])
      .catch((e) => setError(extractErrorMessage(e)))
      .finally(() => setLoading(false));

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (!form.propertyId || !form.checkInDate || !form.checkOutDate || form.checkOutDate <= form.checkInDate) {
      setLiveAvail(null);
      return;
    }
    api
      .get(`/properties/${form.propertyId}/availability?checkIn=${form.checkInDate}&checkOut=${form.checkOutDate}`)
      .then((r) => {
        const roomTypes = (r.data.data.roomTypes ?? []) as { availableUnits: number; totalUnits: number }[];
        const totalAvailableUnits = roomTypes.reduce((s, rt) => s + Number(rt.availableUnits ?? 0), 0);
        const totalUnits = roomTypes.reduce((s, rt) => s + Number(rt.totalUnits ?? 0), 0);
        setLiveAvail({
          entirePropertyAvailable: Boolean(r.data.data.entirePropertyAvailable),
          totalAvailableUnits,
          totalUnits,
        });
      })
      .catch(() => setLiveAvail(null));
  }, [form.propertyId, form.checkInDate, form.checkOutDate]);

  const selectedProperty = properties.find((p) => p.id === form.propertyId);
  const availConflict =
    liveAvail !== null &&
    ((form.requestType === 'ENTIRE_PROPERTY' && !liveAvail.entirePropertyAvailable) ||
      (form.requestType !== 'ENTIRE_PROPERTY' && form.requestedRooms > liveAvail.totalAvailableUnits));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    if (!form.checkInDate || !form.checkOutDate || form.checkOutDate <= form.checkInDate) {
      setError('Please tap available green date slots on the calendar below first.');
      return;
    }
    const nights = Math.round(
      (new Date(`${form.checkOutDate}T00:00:00Z`).getTime() - new Date(`${form.checkInDate}T00:00:00Z`).getTime()) / 86400000,
    );
    setConfirmReq({
      title: `Confirm Special Request (${nights} Night${nights === 1 ? '' : 's'})`,
      description: `Send ${form.requestType.replace(/_/g, ' ')} request for "${selectedProperty?.name ?? 'Property'}" (${form.checkInDate} → ${form.checkOutDate}, ${form.requestedRooms} room(s), ${form.expectedGuests} guest(s)) for review and quotation?`,
      confirmLabel: 'Confirm & Submit Request',
      variant: availConflict ? 'warning' : 'primary',
      onConfirm: async () => {
        const r = await api.post('/special-requests', form);
        setMsg(`Special request ${r.data.data.bookingCode} submitted for review.`);
        setForm((f) => ({ ...f, requirements: '', budgetRange: '' }));
        await load();
      },
    });
  };

  const acceptQuote = (id: string, code: string, quotedAmount?: string) => {
    setConfirmReq({
      title: `Accept Special Request Quote: ${code}`,
      description: `Confirm acceptance of ${quotedAmount ? formatMoney(quotedAmount) : 'this quotation'}? Complete verified payment in My Bookings to confirm the reservation.`,
      confirmLabel: 'Confirm Accept Quote',
      onConfirm: async () => {
        await api.post(`/special-requests/${id}/accept`);
        setMsg('Quotation accepted. Complete payment from My Bookings to confirm.');
        await load();
      },
    });
  };

  if (loading) return <LoadingState />;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-serif text-3xl font-semibold text-forest">Special Booking Requests</h1>
        <p className="mt-1 text-sm text-stone-600">Bulk rooms, entire-property buyouts, custom arrangements, or plan-limit requests.</p>
      </div>
      {error && <ErrorBanner message={error} />}
      {msg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{msg}</div>}

      <form onSubmit={submit} className="card-surface space-y-6 p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">Property</label>
            <select
              value={form.propertyId}
              onChange={(e) => {
                setForm({ ...form, propertyId: e.target.value, checkInDate: '', checkOutDate: '' });
                setSelectedRoomTypeId('');
                setLiveAvail(null);
              }}
              className="input-field"
              required
            >
              {properties.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.city})</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">Request Type</label>
            <select value={form.requestType} onChange={(e) => setForm({ ...form, requestType: e.target.value })} className="input-field">
              <option value="BULK_ROOM">Bulk Room Booking</option>
              <option value="ENTIRE_PROPERTY">Entire Property</option>
              <option value="CUSTOM_ARRANGEMENT">Custom Arrangement</option>
              <option value="PLAN_LIMIT_OVERRIDE">Plan Limit Override</option>
              <option value="SPECIAL_SERVICE">Special Service</option>
            </select>
          </div>
        </div>

        {/* Live BookMyShow-style Month Calendar showing booked (red) vs open (green) dates */}
        {form.propertyId && (
          <div className="rounded-xl border border-stone-200 bg-white p-4">
            <AvailabilityMonthCalendar
              propertyId={form.propertyId}
              roomTypes={selectedProperty?.roomTypes ?? []}
              selectedRoomTypeId={selectedRoomTypeId}
              onSelectRoomType={(rtId) => setSelectedRoomTypeId(rtId)}
              checkIn={form.checkInDate}
              checkOut={form.checkOutDate}
              onChangeRange={(ci, co) => setForm((f) => ({ ...f, checkInDate: ci, checkOutDate: co }))}
              checkInTime="14:00"
              checkOutTime="11:00"
            />
          </div>
        )}

        {liveAvail && (
          <div
            className={`rounded-lg border px-4 py-3 text-xs ${
              availConflict
                ? 'border-amber-300 bg-amber-50 text-amber-900'
                : 'border-emerald-200 bg-emerald-50 text-emerald-900'
            }`}
          >
            {form.requestType === 'ENTIRE_PROPERTY' ? (
              liveAvail.entirePropertyAvailable ? (
                <span>
                  <strong>Entire Property is FREE</strong> on {form.checkInDate} → {form.checkOutDate} ({liveAvail.totalAvailableUnits} of {liveAvail.totalUnits} rooms open). Ready to raise your request!
                </span>
              ) : (
                <span>
                  <strong>Partial booking conflict:</strong> Only {liveAvail.totalAvailableUnits} of {liveAvail.totalUnits} rooms are open on these dates. Choose different green dates or switch to Bulk Room Booking.
                </span>
              )
            ) : liveAvail.totalAvailableUnits >= form.requestedRooms ? (
              <span>
                <strong>Good news:</strong> {liveAvail.totalAvailableUnits} of {liveAvail.totalUnits} rooms are available for your {form.requestedRooms}-room request on these dates.
              </span>
            ) : (
              <span>
                <strong>Room count notice:</strong> Only {liveAvail.totalAvailableUnits} of {liveAvail.totalUnits} rooms are free on these dates (you requested {form.requestedRooms}). Reduce room count or tap other green dates.
              </span>
            )}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">Requested Rooms</label>
            <input type="number" min={1} value={form.requestedRooms} onChange={(e) => setForm({ ...form, requestedRooms: Number(e.target.value) })} className="input-field" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">Expected Guests</label>
            <input type="number" min={1} value={form.expectedGuests} onChange={(e) => setForm({ ...form, expectedGuests: Number(e.target.value) })} className="input-field" required />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-stone-700">Requirements (min 10 chars)</label>
            <textarea rows={3} value={form.requirements} onChange={(e) => setForm({ ...form, requirements: e.target.value })} className="input-field" required />
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={!form.checkInDate || !form.checkOutDate}
              className="btn-primary disabled:opacity-50"
            >
              {form.checkInDate && form.checkOutDate
                ? 'Submit Special Request'
                : 'Select Green Dates Above First'}
            </button>
          </div>
        </div>
      </form>

      <div className="space-y-3">
        {requests.length === 0 ? (
          <EmptyState title="No special requests yet" description="Submit a custom request above to start review." />
        ) : (
          requests.map((r) => {
            const sr = r.specialRequest as { requestType: string; quotedAmount?: string; rejectionReason?: string } | undefined;
            return (
              <div key={String(r.id)} className="card-surface flex flex-wrap items-center justify-between gap-4 p-5">
                <div>
                  <p className="font-mono text-xs text-stone-500">{String(r.bookingCode)} · {sr?.requestType.replace(/_/g, ' ')}</p>
                  <h3 className="font-serif text-lg font-medium text-forest">{String((r.property as { name: string })?.name)}</h3>
                  <p className="text-xs text-stone-600">{String(r.checkInDate).slice(0, 10)} → {String(r.checkOutDate).slice(0, 10)}</p>
                  {sr?.rejectionReason && <p className="mt-1 text-xs text-rose-700">Reason: {sr.rejectionReason}</p>}
                </div>
                <div className="flex items-center gap-3">
                  {sr?.quotedAmount && <span className="font-semibold text-forest">{formatMoney(sr.quotedAmount)}</span>}
                  <StatusBadge status={String(r.status)} />
                  {r.status === 'QUOTATION_SENT' && (
                    <button onClick={() => acceptQuote(String(r.id), String(r.bookingCode), sr?.quotedAmount)} className="btn-primary py-1.5 text-xs">Accept Quote</button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
      <ConfirmActionModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}

export function MemberPaymentsPage() {
  const [payments, setPayments] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    api.get('/payments/me').then((r) => setPayments(r.data.data ?? [])).finally(() => setLoading(false));
  }, []);
  if (loading) return <LoadingState />;

  return (
    <div className="space-y-5">
      <h1 className="font-serif text-3xl font-semibold text-forest">Payments &amp; Refunds</h1>
      {payments.length === 0 ? (
        <EmptyState title="No payment transactions" description="All membership, booking, and event payment receipts appear here." />
      ) : (
        <div className="space-y-3">
          {payments.map((p) => {
            const refunds = (p.refunds as Array<{ refundReference: string; amount: string; status: string }>) ?? [];
            return (
              <div key={String(p.id)} className="card-surface p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-mono text-xs text-stone-500">{String(p.paymentReference)} · {String(p.purpose).replace(/_/g, ' ')}</p>
                    <p className="text-xs text-stone-500">Order: {String(p.providerOrderId ?? '—')} · Provider: {String(p.provider)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-serif text-xl font-semibold text-forest">{formatMoney(p.amount as string, String(p.currency))}</span>
                    <StatusBadge status={String(p.status)} />
                  </div>
                </div>
                {refunds.length > 0 && (
                  <div className="mt-3 rounded-lg bg-purple-50 px-3 py-2 text-xs text-purple-900">
                    Refunds: {refunds.map((rf) => `${rf.refundReference} (${formatMoney(rf.amount)} - ${rf.status})`).join(', ')}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function MemberSupportPage() {
  const [tickets, setTickets] = useState<Array<Record<string, unknown>>>([]);
  const [form, setForm] = useState({ category: 'GENERAL', subject: '', description: '', bookingRef: '' });
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const load = () => api.get('/support/tickets/me').then((r) => setTickets(r.data.data ?? [])).finally(() => setLoading(false));
  useEffect(() => { void load(); }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const r = await api.post('/support/tickets', { ...form, bookingRef: form.bookingRef || undefined });
      setMsg(`Support ticket ${r.data.data.ticketCode} created.`);
      setForm({ category: 'GENERAL', subject: '', description: '', bookingRef: '' });
      await load();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  if (loading) return <LoadingState />;
  return (
    <div className="space-y-7">
      <h1 className="font-serif text-3xl font-semibold text-forest">Support Tickets</h1>
      {error && <ErrorBanner message={error} />}
      {msg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{msg}</div>}
      <form onSubmit={submit} className="card-surface space-y-4 p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="input-field">
            <option value="GENERAL">General Enquiry</option>
            <option value="BOOKING_COMPLAINT">Booking Complaint</option>
            <option value="PAYMENT_COMPLAINT">Payment Complaint</option>
            <option value="REFUND_COMPLAINT">Refund Complaint</option>
            <option value="PROPERTY_COMPLAINT">Property Complaint</option>
            <option value="EVENT_ENQUIRY">Event Enquiry</option>
          </select>
          <input value={form.bookingRef} onChange={(e) => setForm({ ...form, bookingRef: e.target.value })} placeholder="Booking Ref (optional)" className="input-field" />
        </div>
        <input value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="Subject" className="input-field" required />
        <textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Describe your issue or question..." className="input-field" required />
        <button type="submit" className="btn-primary">Create Ticket</button>
      </form>
      <div className="space-y-3">
        {tickets.map((t) => (
          <div key={String(t.id)} className="card-surface flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <p className="font-mono text-xs text-stone-500">{String(t.ticketCode)} · {String(t.category).replace(/_/g, ' ')}</p>
              <p className="font-medium text-forest">{String(t.subject)}</p>
            </div>
            <StatusBadge status={String(t.status)} />
          </div>
        ))}
      </div>
    </div>
  );
}
