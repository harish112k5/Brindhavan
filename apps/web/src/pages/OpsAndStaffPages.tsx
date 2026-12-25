import { useEffect, useState } from 'react';
import { api, extractErrorMessage } from '../services/api';
import { EmptyState, ErrorBanner, LoadingState, StatusBadge } from '../components/ui';
import { ConfirmActionModal, type ConfirmRequest } from '../components/ConfirmActionModal';

export function OpsArrivalsPage() {
  const [arrivals, setArrivals] = useState<Array<Record<string, unknown>>>([]);
  const [rooms, setRooms] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [showWalkIn, setShowWalkIn] = useState(false);
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);
  const [walkIn, setWalkIn] = useState({
    propertyId: '',
    roomTypeId: '',
    roomId: '',
    checkInDate: new Date().toISOString().slice(0, 10),
    checkOutDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    guestName: '',
    adults: 2,
    walkInIdType: 'Aadhaar',
    walkInIdRef: '',
    paymentReceiptRef: '',
    overrideDiscountPct: '',
    overrideReason: '',
  });

  const load = () =>
    Promise.all([
      api.get('/operations/arrivals').then((r) => setArrivals(r.data.data ?? [])),
      api.get('/operations/rooms').then((r) => setRooms(r.data.data ?? [])),
    ])
      .catch((e) => setError(extractErrorMessage(e)))
      .finally(() => setLoading(false));

  useEffect(() => {
    void load();
  }, []);

  if (loading) return <LoadingState />;

  const propertyOptions = Array.from(
    new Map(
      rooms.map((r) => [
        String(r.propertyId),
        { id: String(r.propertyId), name: String((r.property as { name: string })?.name ?? 'Property') },
      ]),
    ).values(),
  );
  const activeWalkInPropertyId = walkIn.propertyId || propertyOptions[0]?.id || '';
  const roomTypeOptions = Array.from(
    new Map(
      rooms
        .filter((r) => String(r.propertyId) === activeWalkInPropertyId)
        .map((r) => [
          String(r.roomTypeId),
          { id: String(r.roomTypeId), name: String((r.roomType as { name: string })?.name ?? 'Room Type') },
        ]),
    ).values(),
  );
  const activeWalkInRoomTypeId = walkIn.roomTypeId && roomTypeOptions.some((rt) => rt.id === walkIn.roomTypeId)
    ? walkIn.roomTypeId
    : roomTypeOptions[0]?.id || '';

  const submitWalkIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      const payload: Record<string, unknown> = {
        propertyId: activeWalkInPropertyId,
        roomTypeId: activeWalkInRoomTypeId,
        ...(walkIn.roomId ? { roomId: walkIn.roomId } : {}),
        checkInDate: walkIn.checkInDate,
        checkOutDate: walkIn.checkOutDate,
        guestName: walkIn.guestName.trim(),
        adults: Number(walkIn.adults),
        walkInIdType: walkIn.walkInIdType.trim(),
        walkInIdRef: walkIn.walkInIdRef.trim(),
        paymentReceiptRef: walkIn.paymentReceiptRef.trim(),
      };
      if (walkIn.overrideDiscountPct.trim()) {
        payload.overrideDiscountPct = Number(walkIn.overrideDiscountPct);
        payload.overrideReason = walkIn.overrideReason.trim() || 'Front-desk authorized override';
      }
      const res = await api.post('/operations/walk-in', payload);
      setMsg(`Walk-in booking ${res.data.data.bookingCode} confirmed & room locked in PostgreSQL.`);
      setShowWalkIn(false);
      setWalkIn((w) => ({ ...w, roomId: '', guestName: '', walkInIdRef: '', paymentReceiptRef: '', overrideDiscountPct: '', overrideReason: '' }));
      await load();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-serif text-3xl font-semibold text-forest">Property Operations Desk</h1>
        {propertyOptions.length > 0 && (
          <button onClick={() => setShowWalkIn((v) => !v)} className="btn-primary py-2 text-xs">
            {showWalkIn ? 'Close Walk-In Form' : '+ Walk-In Booking'}
          </button>
        )}
      </div>
      {error && <ErrorBanner message={error} />}
      {msg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{msg}</div>}

      {showWalkIn && (
        <form onSubmit={submitWalkIn} className="card-surface grid gap-3 p-6 sm:grid-cols-3">
          <h2 className="font-serif text-xl font-medium text-forest sm:col-span-3">Front-Desk Walk-In Booking</h2>
          <select value={activeWalkInPropertyId} onChange={(e) => setWalkIn({ ...walkIn, propertyId: e.target.value, roomTypeId: '' })} className="input-field" required>
            {propertyOptions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select value={activeWalkInRoomTypeId} onChange={(e) => setWalkIn({ ...walkIn, roomTypeId: e.target.value, roomId: '' })} className="input-field" required>
            {roomTypeOptions.map((rt) => <option key={rt.id} value={rt.id}>{rt.name}</option>)}
          </select>
          <select value={walkIn.roomId} onChange={(e) => setWalkIn({ ...walkIn, roomId: e.target.value })} className="input-field">
            <option value="">Auto-assign next free room</option>
            {rooms
              .filter((r) => String(r.propertyId) === activeWalkInPropertyId && String(r.roomTypeId) === activeWalkInRoomTypeId && !r.isAdminLocked)
              .map((r) => (
                <option key={String(r.id)} value={String(r.id)}>
                  Room {String(r.roomNumber)} ({String(r.operationalStatus)})
                </option>
              ))}
          </select>
          <input type="number" min={1} max={20} value={walkIn.adults} onChange={(e) => setWalkIn({ ...walkIn, adults: Number(e.target.value) })} placeholder="Adults" className="input-field" required />
          <input type="date" value={walkIn.checkInDate} onChange={(e) => setWalkIn({ ...walkIn, checkInDate: e.target.value })} className="input-field" required />
          <input type="date" value={walkIn.checkOutDate} onChange={(e) => setWalkIn({ ...walkIn, checkOutDate: e.target.value })} className="input-field" required />
          <input value={walkIn.guestName} onChange={(e) => setWalkIn({ ...walkIn, guestName: e.target.value })} placeholder="Guest Full Name" className="input-field" required />
          <select value={walkIn.walkInIdType} onChange={(e) => setWalkIn({ ...walkIn, walkInIdType: e.target.value })} className="input-field">
            <option value="Aadhaar">Aadhaar</option>
            <option value="Passport">Passport</option>
            <option value="Driving License">Driving License</option>
            <option value="Voter ID">Voter ID</option>
          </select>
          <input value={walkIn.walkInIdRef} onChange={(e) => setWalkIn({ ...walkIn, walkInIdRef: e.target.value })} placeholder="ID Reference No." className="input-field" required />
          <input value={walkIn.paymentReceiptRef} onChange={(e) => setWalkIn({ ...walkIn, paymentReceiptRef: e.target.value })} placeholder="UPI / Card / Cash Receipt Ref" className="input-field" required />
          <input type="number" min={0} max={50} step="0.5" value={walkIn.overrideDiscountPct} onChange={(e) => setWalkIn({ ...walkIn, overrideDiscountPct: e.target.value })} placeholder="Staff Override % (optional)" className="input-field" />
          <input value={walkIn.overrideReason} onChange={(e) => setWalkIn({ ...walkIn, overrideReason: e.target.value })} placeholder="Override Reason (audited)" className="input-field sm:col-span-2" />
          <button type="submit" className="btn-primary sm:col-span-3">Confirm Walk-In &amp; Lock Physical Room</button>
        </form>
      )}

      <section>
        <h2 className="mb-3 font-serif text-2xl font-medium text-forest">Arrivals &amp; In-House Guests</h2>
        {arrivals.length === 0 ? (
          <EmptyState title="No upcoming arrivals" description="Confirmed and checked-in bookings for your assigned properties appear here." />
        ) : (
          <div className="space-y-3">
            {arrivals.map((b) => (
              <div key={String(b.id)} className="card-surface flex flex-wrap items-center justify-between gap-4 p-4">
                <div>
                  <p className="font-mono text-xs text-stone-500">{String(b.bookingCode)} · {String((b.property as { name: string })?.name)}</p>
                  <p className="font-medium text-forest">{String((b.user as { fullName: string })?.fullName)}</p>
                  <p className="text-xs text-stone-600">{String(b.checkInDate).slice(0, 10)} → {String(b.checkOutDate).slice(0, 10)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={String(b.status)} />
                  {b.status === 'CONFIRMED' && (
                    <button
                      onClick={() =>
                        setConfirmReq({
                          title: `Confirm Check-In: ${String(b.bookingCode)}`,
                          description: `Check in ${String((b.user as { fullName: string })?.fullName)} at ${String((b.property as { name: string })?.name)}?`,
                          confirmLabel: 'Confirm Check-In',
                          onConfirm: async () => {
                            await api.post(`/operations/check-in/${b.id}`, {});
                            setMsg(`Guest checked in for ${String(b.bookingCode)}.`);
                            await load();
                          },
                        })
                      }
                      className="btn-primary py-1.5 text-xs"
                    >
                      Check In
                    </button>
                  )}
                  {b.status === 'CHECKED_IN' && (
                    <button
                      onClick={() =>
                        setConfirmReq({
                          title: `Confirm Check-Out: ${String(b.bookingCode)}`,
                          description: `Check out ${String((b.user as { fullName: string })?.fullName)} and move room to cleaning?`,
                          confirmLabel: 'Confirm Check-Out',
                          variant: 'warning',
                          onConfirm: async () => {
                            await api.post(`/operations/check-out/${b.id}`, {});
                            setMsg(`Guest checked out for ${String(b.bookingCode)}.`);
                            await load();
                          },
                        })
                      }
                      className="btn-brass py-1.5 text-xs"
                    >
                      Check Out
                    </button>
                  )}
                  {String(b.bookingCode).startsWith('WLK-') && ['CONFIRMED', 'CHECKED_IN'].includes(String(b.status)) && (
                    <button
                      onClick={() =>
                        setConfirmReq({
                          title: `Release Direct Walk-In: ${String(b.bookingCode)}`,
                          description: 'Release this room lock so online members and other guests can book it again immediately?',
                          confirmLabel: 'Confirm Release Room',
                          variant: 'danger',
                          onConfirm: async () => {
                            await api.post(`/operations/walk-in/${b.id}/release`, {});
                            setMsg(`Walk-in ${String(b.bookingCode)} released — room is now free on the platform.`);
                            await load();
                          },
                        })
                      }
                      className="btn-outline border-rose-300 py-1.5 text-xs text-rose-700"
                    >
                      Release Room
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-3 font-serif text-2xl font-medium text-forest">Physical Room Status Board</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {rooms.map((r) => (
            <div key={String(r.id)} className="card-surface p-4">
              <p className="font-serif text-lg font-medium text-forest">Room {String(r.roomNumber)}</p>
              <p className="text-xs text-stone-500">{String((r.roomType as { name: string })?.name)}</p>
              <div className="mt-2 flex items-center justify-between">
                <StatusBadge status={String(r.operationalStatus)} />
                {r.operationalStatus === 'CLEANING' && (
                  <button
                    onClick={() =>
                      setConfirmReq({
                        title: `Mark Room ${String(r.roomNumber)} Ready`,
                        description: 'Confirm housekeeping is finished and mark this room AVAILABLE?',
                        confirmLabel: 'Confirm Ready',
                        onConfirm: async () => {
                          await api.patch(`/operations/rooms/${r.id}/status`, { operationalStatus: 'AVAILABLE' });
                          setMsg(`Room ${String(r.roomNumber)} marked AVAILABLE.`);
                          await load();
                        },
                      })
                    }
                    className="text-xs font-medium text-forest hover:underline"
                  >
                    Mark Ready
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
      <ConfirmActionModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}

export function BookingStaffQueuePage() {
  const [callbacks, setCallbacks] = useState<Array<Record<string, unknown>>>([]);
  const [events, setEvents] = useState<Array<Record<string, unknown>>>([]);
  const [specials, setSpecials] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  const load = () =>
    Promise.all([
      api.get('/support/callbacks').then((r) => setCallbacks(r.data.data ?? [])),
      api.get('/events/requests').then((r) => setEvents(r.data.data ?? [])),
      api.get('/special-requests').then((r) => setSpecials(r.data.data ?? [])),
    ])
      .catch((e) => setError(extractErrorMessage(e)))
      .finally(() => setLoading(false));

  useEffect(() => {
    void load();
  }, []);

  const sendEventQuote = (eventId: string, code: string) => {
    setConfirmReq({
      title: `Send Event Quotation: ${code}`,
      description: 'Creates a new versioned quotation and notifies the member for acceptance before advance payment.',
      confirmLabel: 'Confirm & Send Quote',
      fields: [
        { key: 'venue', label: 'Venue Charge (INR)', type: 'number', min: 0, defaultValue: '50000', required: true },
        { key: 'catering', label: 'Catering Charge (INR)', type: 'number', min: 0, defaultValue: '25000', required: true },
        { key: 'decor', label: 'Decoration Charge (INR)', type: 'number', min: 0, defaultValue: '15000', required: true },
      ],
      onConfirm: async (vals) => {
        await api.post(`/events/requests/${eventId}/quotations`, {
          venueCharge: Number(vals.venue),
          cateringCharge: Number(vals.catering),
          decorationCharge: Number(vals.decor),
          cancellationTerms: 'Standard configurable event cancellation terms apply.',
        });
        setMsg(`New quotation version sent for ${code}.`);
        await load();
      },
    });
  };

  const approveSpecial = (bookingId: string, code: string) => {
    setConfirmReq({
      title: `Approve & Quote Special Request: ${code}`,
      description: 'Approval alone does not confirm the booking — the member must accept this quote and complete verified payment.',
      confirmLabel: 'Confirm Send Quote',
      fields: [{ key: 'subtotal', label: 'Quoted Subtotal (excl. tax, INR)', type: 'number', min: 1, required: true }],
      onConfirm: async (vals) => {
        await api.post(`/special-requests/${bookingId}/approve`, { quotedSubtotal: Number(vals.subtotal) });
        setMsg(`Special request quotation sent for ${code}.`);
        await load();
      },
    });
  };

  if (loading) return <LoadingState />;

  return (
    <div className="space-y-8">
      <h1 className="font-serif text-3xl font-semibold text-forest">Booking Staff Queue</h1>
      {error && <ErrorBanner message={error} />}
      {msg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{msg}</div>}

      <section>
        <h2 className="mb-3 font-serif text-2xl font-medium text-forest">Special Booking Requests</h2>
        {specials.length === 0 ? (
          <EmptyState title="No special requests" description="Custom and bulk room requests appear here." />
        ) : (
          <div className="space-y-3">
            {specials.map((s) => (
              <div key={String(s.id)} className="card-surface flex flex-wrap items-center justify-between gap-4 p-4">
                <div>
                  <p className="font-mono text-xs text-stone-500">{String(s.bookingCode)}</p>
                  <p className="font-medium text-forest">{String((s.property as { name: string })?.name)}</p>
                  <p className="text-xs text-stone-600">{String(s.checkInDate).slice(0, 10)} → {String(s.checkOutDate).slice(0, 10)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={String(s.status)} />
                  {['REQUESTED', 'UNDER_REVIEW', 'OWNER_REVIEW'].includes(String(s.status)) && (
                    <button onClick={() => approveSpecial(String(s.id), String(s.bookingCode))} className="btn-primary py-1.5 text-xs">Approve &amp; Quote</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-3 font-serif text-2xl font-medium text-forest">Event Requests &amp; Quotation Builder</h2>
        {events.length === 0 ? (
          <EmptyState title="No pending event requests" description="New member event briefs appear here for coordination and quotation preparation." />
        ) : (
          <div className="space-y-3">
            {events.map((e) => (
              <div key={String(e.id)} className="card-surface flex flex-wrap items-center justify-between gap-4 p-4">
                <div>
                  <p className="font-mono text-xs text-stone-500">{String(e.requestCode)}</p>
                  <p className="font-medium text-forest">{String(e.eventType).replace(/_/g, ' ')} — {String((e.property as { name: string })?.name)}</p>
                  <p className="text-xs text-stone-600">{String(e.eventDate).slice(0, 10)} · {String(e.expectedGuests)} guests</p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={String(e.status)} />
                  <button onClick={() => sendEventQuote(String(e.id), String(e.requestCode))} className="btn-brass py-1.5 text-xs">Send Quotation</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-3 font-serif text-2xl font-medium text-forest">Callback Enquiries</h2>
        {callbacks.length === 0 ? (
          <EmptyState title="No callback requests" description="Public enquiries submitted on the website appear here." />
        ) : (
          <div className="space-y-3">
            {callbacks.map((c) => (
              <div key={String(c.id)} className="card-surface flex flex-wrap items-center justify-between gap-4 p-4">
                <div>
                  <p className="font-medium text-forest">{String(c.fullName)} ({String(c.phone)})</p>
                  <p className="text-xs text-stone-600">{String(c.topic)} — {String(c.message ?? '')}</p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={String(c.status)} />
                  {c.status !== 'RESOLVED' && (
                    <button
                      onClick={() =>
                        setConfirmReq({
                          title: `Resolve Callback: ${String(c.fullName)}`,
                          description: `Mark enquiry (${String(c.phone)}) as resolved?`,
                          confirmLabel: 'Confirm Resolve',
                          onConfirm: async () => {
                            await api.patch(`/support/callbacks/${c.id}`, { status: 'RESOLVED' });
                            setMsg(`Callback for ${String(c.fullName)} resolved.`);
                            await load();
                          },
                        })
                      }
                      className="btn-outline py-1 text-xs"
                    >
                      Mark Resolved
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      <ConfirmActionModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}
