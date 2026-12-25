import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, extractErrorMessage } from '../services/api';
import { EmptyState, ErrorBanner, formatMoney, LoadingState, StatusBadge } from '../components/ui';
import { ConfirmActionModal, type ConfirmRequest } from '../components/ConfirmActionModal';

export function MemberOverview() {
  const [membership, setMembership] = useState<Record<string, unknown> | null>(null);
  const [bookings, setBookings] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      api.get('/membership/me').then((r) => setMembership(r.data.data)),
      api.get('/bookings/me').then((r) => setBookings(r.data.data ?? [])),
    ]).finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingState />;

  const snap = ((membership?.purchase as Record<string, unknown> | undefined)?.snapshot as Record<string, unknown> | undefined);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-serif text-3xl font-semibold text-forest">Member Dashboard</h1>
        <p className="mt-1 text-sm text-stone-600">Your individual membership, bookings, events, and support updates.</p>
      </div>

      {/* Membership Card */}
      <div className="rounded-2xl bg-forest p-7 text-white shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-brass-light">Individual Membership (Non-Transferable)</p>
            {membership ? (
              <>
                <h2 className="mt-2 font-serif text-3xl font-semibold">{String(snap?.planName ?? 'Active Plan')}</h2>
                <p className="mt-1 text-sm text-stone-300">
                  Member No: <span className="font-mono text-white">{String(membership.membershipNumber)}</span> · Valid until{' '}
                  {String(membership.expiresAt).slice(0, 10)}
                </p>
              </>
            ) : (
              <>
                <h2 className="mt-2 font-serif text-2xl font-semibold">No Active Membership</h2>
                <p className="mt-1 text-sm text-stone-300">Purchase an individual membership plan to unlock instant room and event bookings.</p>
              </>
            )}
          </div>
          {membership ? (
            <div className="flex flex-col items-end gap-2">
              <StatusBadge status={String(membership.status)} />
              <Link
                to={`/verify-membership/${String(membership.qrVerificationToken || membership.membershipNumber)}`}
                className="rounded-md bg-white/15 px-3 py-1 text-[11px] font-medium text-white hover:bg-white/25"
              >
                Digital Verify Card →
              </Link>
            </div>
          ) : (
            <Link to="/memberships" className="btn-brass">View Plans</Link>
          )}
        </div>
      </div>

      {/* Recent Bookings */}
      <section>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-serif text-2xl font-medium text-forest">Recent Bookings</h3>
          <Link to="/properties" className="btn-outline py-2 text-xs">Book a Stay</Link>
        </div>
        {bookings.length === 0 ? (
          <EmptyState
            title="No bookings yet"
            description="Once you have an active membership, browse our published stays to place an instant booking."
            action={<Link to="/properties" className="btn-primary">Browse Properties</Link>}
          />
        ) : (
          <div className="space-y-3">
            {bookings.slice(0, 5).map((b) => (
              <div key={String(b.id)} className="card-surface flex flex-wrap items-center justify-between gap-4 p-4">
                <div>
                  <p className="font-mono text-xs text-stone-500">{String(b.bookingCode)}</p>
                  <h4 className="font-serif text-lg font-medium text-forest">{String((b.property as { name: string })?.name)}</h4>
                  <p className="text-xs text-stone-600">
                    {String(b.checkInDate).slice(0, 10)} → {String(b.checkOutDate).slice(0, 10)} ({String(b.nights)} nights)
                  </p>
                </div>
                <div className="flex items-center gap-4">
                  <span className="font-semibold text-forest">
                    {formatMoney((b.priceSnapshot as { totalAmount?: string } | undefined)?.totalAmount)}
                  </span>
                  <StatusBadge status={String(b.status)} />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function MemberBookingsPage() {
  const [bookings, setBookings] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [invoice, setInvoice] = useState<Record<string, unknown> | null>(null);
  const [pendingPayment, setPendingPayment] = useState<{
    id: string;
    providerOrderId: string;
    amount: string | number;
    currency: string;
    mode: string;
  } | null>(null);
  const [confirmingPay, setConfirmingPay] = useState(false);
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  const load = () =>
    api
      .get('/bookings/me')
      .then((r) => setBookings(r.data.data ?? []))
      .catch((e) => setError(extractErrorMessage(e)))
      .finally(() => setLoading(false));

  useEffect(() => {
    void load();
  }, []);

  const initiatePay = async (bookingId: string) => {
    setError('');
    setMsg('');
    try {
      const r = await api.post('/payments/initiate', { purpose: 'BOOKING_FULL', bookingId });
      const { payment, checkout } = r.data.data;
      if (checkout.mode === 'SANDBOX') {
        setPendingPayment({
          id: payment.id,
          providerOrderId: payment.providerOrderId,
          amount: payment.amount,
          currency: payment.currency,
          mode: checkout.mode,
        });
        return;
      }
      setMsg(`Payment order ${payment.providerOrderId} initiated (${checkout.mode}). Confirmation occurs strictly via signed payment webhook.`);
    } catch (e) {
      setError(extractErrorMessage(e));
    }
  };

  const confirmSandboxBookingPay = async () => {
    if (!pendingPayment) return;
    setConfirmingPay(true);
    setError('');
    try {
      await api.post('/payments/sandbox/simulate-webhook', { paymentId: pendingPayment.id, outcome: 'SUCCEEDED' });
      setMsg(`Payment verified! Booking confirmed for order ${pendingPayment.providerOrderId}.`);
      setPendingPayment(null);
      await load();
    } catch (e) {
      setError(extractErrorMessage(e));
    } finally {
      setConfirmingPay(false);
    }
  };

  const viewInvoice = async (bookingId: string) => {
    setError('');
    try {
      const r = await api.get(`/bookings/${bookingId}/invoice`);
      setInvoice(r.data.data);
    } catch (e) {
      setError(extractErrorMessage(e));
    }
  };

  const submitReview = (bookingId: string) => {
    setConfirmReq({
      title: 'Review Your Completed Stay',
      description: 'Your verified stay review will appear on the property page.',
      confirmLabel: 'Confirm Publish Review',
      fields: [
        { key: 'rating', label: 'Star Rating (1–5)', type: 'number', min: 1, max: 5, defaultValue: '5', required: true },
        { key: 'comment', label: 'Your Review', type: 'textarea', required: true, placeholder: 'Share your experience...' },
      ],
      onConfirm: async (vals) => {
        await api.post(`/reviews/bookings/${bookingId}`, { rating: Number(vals.rating), comment: vals.comment.trim() });
        setMsg('Thank you! Your verified stay review has been published.');
      },
    });
  };

  const cancelBooking = (bookingId: string) => {
    setConfirmReq({
      title: 'Cancel Booking',
      description: 'Cancel this booking per the policy snapshot accepted at checkout? Refunds (if eligible) follow the accepted policy.',
      confirmLabel: 'Confirm Cancellation',
      variant: 'danger',
      fields: [{ key: 'reason', label: 'Cancellation Reason', type: 'textarea', required: true, placeholder: 'Tell us why you are cancelling...' }],
      onConfirm: async (vals) => {
        await api.post(`/bookings/${bookingId}/cancel`, { reason: vals.reason.trim() });
        setMsg('Booking cancelled per accepted policy snapshot.');
        await load();
      },
    });
  };

  if (loading) return <LoadingState />;

  return (
    <div className="space-y-6">
      <h1 className="font-serif text-3xl font-semibold text-forest">My Bookings</h1>
      {error && <ErrorBanner message={error} />}
      {msg && <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">{msg}</div>}
      {bookings.length === 0 ? (
        <EmptyState title="No bookings found" description="Explore resorts and villas to book your next stay." />
      ) : (
        <div className="space-y-4">
          {bookings.map((b) => (
            <div key={String(b.id)} className="card-surface flex flex-wrap items-center justify-between gap-4 p-5">
              <div>
                <p className="font-mono text-xs text-stone-500">{String(b.bookingCode)} · {String(b.bookingType).replace(/_/g, ' ')}</p>
                <h3 className="font-serif text-xl font-medium text-forest">{String((b.property as { name: string })?.name)}</h3>
                <p className="text-xs text-stone-600">{String(b.checkInDate).slice(0, 10)} → {String(b.checkOutDate).slice(0, 10)}</p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-semibold text-forest">{formatMoney((b.priceSnapshot as { totalAmount?: string } | undefined)?.totalAmount)}</span>
                <StatusBadge status={String(b.status)} />
                {b.status === 'PAYMENT_PENDING' && (
                  <button onClick={() => initiatePay(String(b.id))} className="btn-primary py-1.5 text-xs">Pay Now</button>
                )}
                {['CONFIRMED', 'CHECKED_IN', 'COMPLETED'].includes(String(b.status)) && (
                  <button onClick={() => viewInvoice(String(b.id))} className="btn-outline py-1.5 text-xs">Invoice</button>
                )}
                {b.status === 'COMPLETED' && (
                  <button onClick={() => submitReview(String(b.id))} className="btn-brass py-1.5 text-xs">Review Stay</button>
                )}
                {['PAYMENT_PENDING', 'CONFIRMED'].includes(String(b.status)) && (
                  <button onClick={() => cancelBooking(String(b.id))} className="btn-outline py-1.5 text-xs text-rose-700">Cancel</button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {pendingPayment && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-2 sm:items-center sm:p-4">
          <div className="card-surface max-h-[90vh] w-full max-w-md overflow-y-auto p-5 sm:p-6">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-brass-dark">
              Development Mode — Test Booking Payment
            </p>
            <h2 className="mt-1 font-serif text-xl font-semibold text-forest">Complete Booking Payment</h2>
            <div className="mt-4 space-y-2 rounded-lg bg-linen p-4 text-sm">
              <div className="flex justify-between text-stone-600">
                <span>Order Ref</span>
                <span className="font-mono text-xs text-stone-800">{pendingPayment.providerOrderId}</span>
              </div>
              <div className="flex justify-between border-t border-stone-300 pt-2 font-semibold text-forest">
                <span>Total Payable</span>
                <span>{formatMoney(pendingPayment.amount, pendingPayment.currency)}</span>
              </div>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-stone-600">
              No real money is charged. Completing this test payment verifies the signed payment webhook on the backend and immediately confirms your room reservation.
            </p>
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                disabled={confirmingPay}
                onClick={() => {
                  setMsg(`Order ${pendingPayment.providerOrderId} kept pending. Complete payment before the hold expires.`);
                  setPendingPayment(null);
                }}
                className="btn-outline py-2 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmingPay}
                onClick={confirmSandboxBookingPay}
                className="btn-primary py-2 text-xs"
              >
                {confirmingPay ? 'Verifying payment...' : 'Complete Test Payment'}
              </button>
            </div>
          </div>
        </div>
      )}

      {invoice && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-2 sm:items-center sm:p-4">
          <div className="card-surface max-h-[90vh] w-full max-w-lg overflow-y-auto p-5 sm:p-6">
            <div className="flex items-start justify-between border-b border-stone-200 pb-3">
              <div>
                <p className="font-mono text-xs text-stone-500">{String(invoice.invoiceNumber)}</p>
                <h2 className="font-serif text-2xl font-semibold text-forest">Brindhavan Receipt</h2>
              </div>
              <StatusBadge status={String(invoice.status)} />
            </div>
            <div className="mt-4 space-y-2 text-sm text-stone-700">
              <p><strong>Property:</strong> {String((invoice.property as { name: string })?.name)}</p>
              <p><strong>Address:</strong> {String((invoice.property as { address: string })?.address)}</p>
              <p><strong>Member No:</strong> <span className="font-mono">{String(invoice.membershipNumber)}</span></p>
              <p><strong>Stay:</strong> {String(invoice.checkInDate).slice(0, 10)} → {String(invoice.checkOutDate).slice(0, 10)} ({String(invoice.nights)} nights)</p>
              <div className="mt-3 rounded-lg bg-linen p-3">
                <div className="flex justify-between"><span>Subtotal</span><span>{formatMoney((invoice.pricing as { roomSubtotal?: string })?.roomSubtotal)}</span></div>
                <div className="flex justify-between"><span>Member Discount</span><span>-{formatMoney((invoice.pricing as { discountAmount?: string })?.discountAmount)}</span></div>
                <div className="flex justify-between"><span>Tax</span><span>{formatMoney((invoice.pricing as { taxAmount?: string })?.taxAmount)}</span></div>
                <div className="mt-2 flex justify-between border-t border-stone-300 pt-2 font-semibold text-forest">
                  <span>Total</span><span>{formatMoney((invoice.pricing as { totalAmount?: string })?.totalAmount, String((invoice.pricing as { currency?: string })?.currency ?? 'INR'))}</span>
                </div>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button onClick={() => window.print()} className="btn-outline py-1.5 text-xs">Print</button>
              <button onClick={() => setInvoice(null)} className="btn-primary py-1.5 text-xs">Close</button>
            </div>
          </div>
        </div>
      )}
      <ConfirmActionModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}

export function MemberEventsPage() {
  const [events, setEvents] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  const load = () => api.get('/events/requests/me').then((r) => setEvents(r.data.data ?? [])).finally(() => setLoading(false));
  useEffect(() => { void load(); }, []);

  const acceptVersion = (versionId: string, versionNo: number, totalAmount: string) => {
    setConfirmReq({
      title: `Accept Quotation Version v${versionNo}`,
      description: `Confirm acceptance of ${formatMoney(totalAmount)}? Booking confirms only after verified advance payment.`,
      confirmLabel: `Confirm Accept v${versionNo}`,
      onConfirm: async () => {
        await api.post(`/events/quotations/${versionId}/accept`);
        setMsg('Quotation version accepted. Proceed to advance payment verification.');
        await load();
      },
    });
  };

  if (loading) return <LoadingState />;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="font-serif text-3xl font-semibold text-forest">Event Requests &amp; Quotations</h1>
        <Link to="/events" className="btn-primary py-2 text-xs">New Event Request</Link>
      </div>
      {error && <ErrorBanner message={error} />}
      {msg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{msg}</div>}
      {events.length === 0 ? (
        <EmptyState title="No event requests" description="Submit a wedding, beach party, or celebration brief to receive versioned quotations." />
      ) : (
        <div className="space-y-4">
          {events.map((ev) => {
            const quotes = (ev.quotations as Array<{ quotationCode: string; versions: Array<{ id: string; versionNo: number; totalAmount: string; advanceAmount: string; status: string; validUntil: string }> }>) ?? [];
            const latest = quotes[0]?.versions?.[0];
            return (
              <div key={String(ev.id)} className="card-surface p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-mono text-xs text-stone-500">{String(ev.requestCode)}</p>
                    <h3 className="font-serif text-xl font-medium text-forest">{String(ev.eventType).replace(/_/g, ' ')} — {String((ev.property as { name: string })?.name)}</h3>
                    <p className="text-xs text-stone-600">{String(ev.eventDate).slice(0, 10)} · {String(ev.expectedGuests)} guests</p>
                  </div>
                  <StatusBadge status={String(ev.status)} />
                </div>
                {latest && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-linen p-3.5 text-sm">
                    <div>
                      <strong>{quotes[0].quotationCode} v{latest.versionNo}</strong> · Total: {formatMoney(latest.totalAmount)} · Advance: {formatMoney(latest.advanceAmount)} · Valid until {latest.validUntil.slice(0, 10)}
                    </div>
                    {latest.status === 'SENT' && (
                      <button onClick={() => acceptVersion(latest.id, latest.versionNo, latest.totalAmount)} className="btn-primary py-1.5 text-xs">Accept v{latest.versionNo}</button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <ConfirmActionModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}

export function MemberNotificationsPage() {
  const [data, setData] = useState<{ items: Array<{ id: string; title: string; body: string; isRead: boolean; sentAt: string }>; unreadCount: number }>({ items: [], unreadCount: 0 });
  const [loading, setLoading] = useState(true);
  const load = () => api.get('/notifications').then((r) => setData(r.data.data)).finally(() => setLoading(false));
  useEffect(() => { void load(); }, []);

  if (loading) return <LoadingState />;
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="font-serif text-3xl font-semibold text-forest">Notifications ({data.unreadCount} unread)</h1>
        {data.unreadCount > 0 && (
          <button onClick={() => api.post('/notifications/read-all').then(load)} className="btn-outline py-1.5 text-xs">Mark all read</button>
        )}
      </div>
      {data.items.length === 0 ? (
        <EmptyState title="All caught up" description="No notifications yet." />
      ) : (
        <div className="space-y-3">
          {data.items.map((n) => (
            <div key={n.id} className={`card-surface p-4 ${!n.isRead ? 'border-l-4 border-l-brass' : ''}`}>
              <p className="font-medium text-forest">{n.title}</p>
              <p className="mt-1 text-sm text-stone-600">{n.body}</p>
              <p className="mt-1 text-[11px] text-stone-400">{new Date(n.sentAt).toLocaleString()}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
