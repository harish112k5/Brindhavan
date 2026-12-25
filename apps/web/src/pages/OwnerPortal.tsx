import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, extractErrorMessage } from '../services/api';
import { EmptyState, ErrorBanner, formatMoney, LoadingState, StatusBadge } from '../components/ui';
import { ConfirmActionModal, type ConfirmRequest } from '../components/ConfirmActionModal';

export function OwnerOverview() {
  const [profile, setProfile] = useState<Record<string, unknown> | null>(null);
  const [props, setProps] = useState<Array<Record<string, unknown>>>([]);
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);
  const [bookings, setBookings] = useState<Array<Record<string, unknown>>>([]);
  const [settlements, setSettlements] = useState<Array<Record<string, unknown>>>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ name: '', categoryId: '', city: '', state: '', addressLine1: '', maxGuests: 20, description: '', supportsEvents: false, supportsEntireProperty: false });
  const [msg, setMsg] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  const load = () =>
    Promise.all([
      api.get('/owners/me').then((r) => setProfile(r.data.data)),
      api.get('/owners/properties').then((r) => setProps(r.data.data ?? [])).catch(() => {}),
      api.get('/owners/bookings').then((r) => setBookings(r.data.data ?? [])).catch(() => {}),
      api.get('/owners/settlements').then((r) => setSettlements(r.data.data ?? [])).catch(() => {}),
      api.get('/properties/meta/catalog').then((r) => {
        const cats = r.data.data?.categories ?? [];
        setCategories(cats);
        if (cats[0]) setForm((f) => (f.categoryId ? f : { ...f, categoryId: cats[0].id }));
      }).catch(() => {}),
    ])
      .catch((e) => setError(extractErrorMessage(e)))
      .finally(() => setLoading(false));

  useEffect(() => {
    void load();
  }, []);

  const createProperty = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      await api.post('/properties', { ...form, ownershipType: 'THIRD_PARTY' });
      setMsg('Draft property created! Add room types and click Submit for Approval.');
      setShowCreate(false);
      await load();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const submitForApproval = (id: string, name: string) => {
    setConfirmReq({
      title: `Submit "${name}" for Approval`,
      description: 'Send this property listing to Admin for verification and publication review.',
      confirmLabel: 'Confirm Submit',
      onConfirm: async () => {
        await api.post(`/properties/${id}/submit-approval`);
        setMsg(`"${name}" submitted for Admin approval.`);
        await load();
      },
    });
  };

  const addRoomType = (propertyId: string, propName: string) => {
    setConfirmReq({
      title: `Add Room Type to ${propName}`,
      description: 'Create a new room category with its base nightly rate.',
      confirmLabel: 'Confirm Add Room Type',
      fields: [
        { key: 'name', label: 'Room Type Name', type: 'text', placeholder: 'e.g. Deluxe Ocean Room', required: true },
        { key: 'price', label: 'Base Nightly Price (INR)', type: 'number', min: 1, defaultValue: '6000', required: true },
      ],
      onConfirm: async (vals) => {
        await api.post(`/properties/${propertyId}/room-types`, {
          name: vals.name.trim(),
          category: 'ROOM',
          description: `${vals.name.trim()} with comfortable modern amenities.`,
          bedConfiguration: '1 King Bed',
          maxAdults: 2,
          maxChildren: 1,
          maxOccupancy: 3,
          basePrice: Number(vals.price),
        });
        setMsg(`Room type "${vals.name.trim()}" added.`);
        await load();
      },
    });
  };

  const addPhysicalRoom = (propertyId: string, roomTypeId: string, rtName: string) => {
    setConfirmReq({
      title: `Add Physical Room Door (${rtName})`,
      description: 'Each physical door number is locked individually to prevent double booking.',
      confirmLabel: 'Confirm Add Door',
      fields: [{ key: 'roomNumber', label: 'Room Door Number', type: 'text', placeholder: 'e.g. 201', required: true }],
      onConfirm: async (vals) => {
        await api.post(`/properties/${propertyId}/rooms`, { roomTypeId, roomNumber: vals.roomNumber.trim() });
        setMsg(`Physical room ${vals.roomNumber.trim()} added to inventory.`);
        await load();
      },
    });
  };

  const submitBankAccount = () => {
    setConfirmReq({
      title: 'Add Payout Bank Account',
      description: 'Submit bank details for Admin verification before third-party owner settlements are transferred.',
      confirmLabel: 'Confirm Submit Bank Details',
      fields: [
        { key: 'holder', label: 'Account Holder Name', type: 'text', required: true },
        { key: 'bankName', label: 'Bank Name', type: 'text', required: true },
        { key: 'accountNumber', label: 'Account Number', type: 'text', required: true },
        { key: 'routingCode', label: 'IFSC / SWIFT Code', type: 'text', required: true },
      ],
      onConfirm: async (vals) => {
        await api.post('/owners/bank-accounts', {
          accountHolderName: vals.holder.trim(),
          bankName: vals.bankName.trim(),
          accountNumber: vals.accountNumber.trim(),
          routingCode: vals.routingCode.trim(),
        });
        setMsg('Payout bank account submitted for Admin verification.');
        await load();
      },
    });
  };

  if (loading) return <LoadingState />;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-forest">Partner Owner Portal</h1>
          <p className="mt-1 text-sm text-stone-600">{String(profile?.businessName ?? 'Strictly isolated owner workspace')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {profile && <StatusBadge status={String(profile.status)} />}
          <Link to="/ops" className="btn-outline py-2 text-xs">Direct Walk-In Booking Desk</Link>
          {profile?.status === 'APPROVED' && (
            <button onClick={() => setShowCreate((v) => !v)} className="btn-primary py-2 text-xs">
              {showCreate ? 'Close Form' : '+ Add Property'}
            </button>
          )}
        </div>
      </div>

      {error && <ErrorBanner message={error} />}
      {msg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{msg}</div>}

      {showCreate && (
        <form onSubmit={createProperty} className="card-surface grid gap-4 p-6 sm:grid-cols-2">
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Property Name" className="input-field" required />
          <select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} className="input-field" required>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} placeholder="City" className="input-field" required />
          <input value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} placeholder="State" className="input-field" required />
          <input value={form.addressLine1} onChange={(e) => setForm({ ...form, addressLine1: e.target.value })} placeholder="Full Address" className="input-field" required />
          <input type="number" min={1} value={form.maxGuests} onChange={(e) => setForm({ ...form, maxGuests: Number(e.target.value) })} placeholder="Max Guests" className="input-field" required />
          <textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Property description (min 20 chars)..." className="input-field sm:col-span-2" required />
          <div className="flex items-center gap-5 sm:col-span-2 text-sm text-stone-700">
            <label className="flex items-center gap-2"><input type="checkbox" checked={form.supportsEvents} onChange={(e) => setForm({ ...form, supportsEvents: e.target.checked })} /> Supports Events</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={form.supportsEntireProperty} onChange={(e) => setForm({ ...form, supportsEntireProperty: e.target.checked })} /> Entire Property Booking</label>
          </div>
          <button type="submit" className="btn-primary sm:col-span-2">Save Draft Property</button>
        </form>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="card-surface p-5">
          <p className="text-xs uppercase tracking-wider text-stone-500">My Properties</p>
          <p className="mt-2 font-serif text-3xl font-semibold text-forest">{props.length}</p>
        </div>
        <div className="card-surface p-5">
          <p className="text-xs uppercase tracking-wider text-stone-500">Property Bookings</p>
          <p className="mt-2 font-serif text-3xl font-semibold text-forest">{bookings.length}</p>
        </div>
        <div className="card-surface p-5">
          <p className="text-xs uppercase tracking-wider text-stone-500">Settlement Statements</p>
          <p className="mt-2 font-serif text-3xl font-semibold text-forest">{settlements.length}</p>
        </div>
      </div>

      <section>
        <h2 className="mb-3 font-serif text-2xl font-medium text-forest">Owned Properties</h2>
        {props.length === 0 ? (
          <EmptyState title="No properties yet" description="Once your owner account is approved by Admin, add your property listings and room inventory." />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {props.map((p) => (
              <div key={String(p.id)} className="card-surface p-5">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="font-serif text-xl font-medium text-forest">{String(p.name)}</h3>
                    <p className="text-xs text-stone-500">{String(p.city)}, {String(p.state)}</p>
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    <StatusBadge status={String(p.status)} />
                    {Boolean(p.isAdminLocked) ? (
                      <span className="rounded bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800">
                        LOCKED BY ADMIN
                      </span>
                    ) : (
                      <button
                        onClick={() => {
                          const nextVis = !(p.isOwnerVisible ?? true);
                          setConfirmReq({
                            title: `${nextVis ? 'Show' : 'Hide'} "${String(p.name)}"`,
                            description: nextVis
                              ? 'Make this property visible on the public booking platform again?'
                              : 'Hide this property from guests immediately? Existing confirmed bookings stay safe.',
                            confirmLabel: nextVis ? 'Confirm Visible ON' : 'Confirm Visible OFF',
                            variant: nextVis ? 'primary' : 'warning',
                            onConfirm: async () => {
                              await api.patch(`/owners/properties/${p.id}/visibility`, { isOwnerVisible: nextVis });
                              setMsg(`Property visibility turned ${nextVis ? 'ON' : 'OFF'}.`);
                              await load();
                            },
                          });
                        }}
                        className={`rounded px-2.5 py-1 text-[11px] font-semibold ${
                          (p.isOwnerVisible ?? true)
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-stone-200 text-stone-700'
                        }`}
                      >
                        {(p.isOwnerVisible ?? true) ? 'Visible: ON' : 'Visible: OFF'}
                      </button>
                    )}
                    <select
                      value={String(p.ownerAvailabilityStatus ?? 'available')}
                      disabled={Boolean(p.isAdminLocked)}
                      onChange={(e) => {
                        const nextStatus = e.target.value;
                        setConfirmReq({
                          title: `Update Availability: ${String(p.name)}`,
                          description: `Change property availability status to "${nextStatus.replace(/_/g, ' ')}"?`,
                          confirmLabel: 'Confirm Status Change',
                          onConfirm: async () => {
                            await api.patch(`/owners/properties/${p.id}/availability-status`, {
                              ownerAvailabilityStatus: nextStatus,
                            });
                            setMsg(`Updated "${String(p.name)}" availability to ${nextStatus.replace(/_/g, ' ')}.`);
                            await load();
                          },
                        });
                      }}
                      className="rounded border border-stone-300 bg-white px-2 py-1 text-[11px] text-stone-700 disabled:opacity-50"
                      title="Quick availability toggle"
                    >
                      <option value="available">Open for Bookings</option>
                      <option value="partially_available">Partially Available</option>
                      <option value="not_available">Paused</option>
                      <option value="temporarily_closed">Temporarily Closed</option>
                    </select>
                    <button onClick={() => addRoomType(String(p.id), String(p.name))} className="text-xs font-medium text-forest hover:underline">+ Room Type</button>
                    {['DRAFT', 'REJECTED'].includes(String(p.status)) && (
                      <button onClick={() => submitForApproval(String(p.id), String(p.name))} className="btn-outline py-1 text-xs">
                        Submit for Approval
                      </button>
                    )}
                  </div>
                </div>
                {Boolean(p.isAdminLocked) && Boolean(p.adminLockReason) && (
                  <p className="mt-2 rounded bg-rose-50 px-3 py-1.5 text-xs text-rose-800">Admin note: {String(p.adminLockReason)}</p>
                )}
                {Array.isArray(p.roomTypes) && p.roomTypes.length > 0 && (
                  <div className="mt-3 space-y-2 border-t border-stone-100 pt-3 text-xs text-stone-600">
                    {(p.roomTypes as Array<{
                      id: string;
                      name: string;
                      basePrice: string;
                      isActive: boolean;
                      isAdminLocked?: boolean;
                      rooms?: Array<{ id: string; roomNumber: string; isActive: boolean; isAdminLocked?: boolean }>;
                    }>).map((rt) => (
                      <div key={rt.id} className="rounded bg-linen/60 p-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span>
                            <strong>{rt.name}</strong> · {formatMoney(rt.basePrice)}/night ({rt.rooms?.length ?? 0} units)
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            {rt.isAdminLocked ? (
                              <span className="text-[10px] font-semibold text-rose-700">Admin Locked</span>
                            ) : (
                              <>
                                <button
                                  onClick={() =>
                                    setConfirmReq({
                                      title: `Edit Price: ${rt.name}`,
                                      description: 'Update the nightly base rate for future bookings (existing confirmed snapshots are preserved).',
                                      confirmLabel: 'Confirm Price Change',
                                      fields: [{ key: 'basePrice', label: 'New Base Nightly Price (INR)', type: 'number', min: 1, defaultValue: String(rt.basePrice), required: true }],
                                      onConfirm: async (vals) => {
                                        await api.patch(`/properties/${p.id}/room-types/${rt.id}`, { basePrice: Number(vals.basePrice) });
                                        setMsg(`Updated ${rt.name} price to ₹${vals.basePrice}/night.`);
                                        await load();
                                      },
                                    })
                                  }
                                  className="font-medium text-forest hover:underline"
                                >
                                  Edit Price
                                </button>
                                <button
                                  onClick={() => {
                                    const nextActive = !rt.isActive;
                                    setConfirmReq({
                                      title: `${nextActive ? 'Enable' : 'Hide'} Room Type: ${rt.name}`,
                                      description: nextActive
                                        ? `Show "${rt.name}" for guest bookings again?`
                                        : `Hide "${rt.name}" from guest search and new bookings?`,
                                      confirmLabel: nextActive ? 'Confirm Turn ON' : 'Confirm Turn OFF',
                                      variant: nextActive ? 'primary' : 'warning',
                                      onConfirm: async () => {
                                        await api.patch(`/properties/${p.id}/room-types/${rt.id}`, { isActive: nextActive });
                                        setMsg(`Room type "${rt.name}" turned ${nextActive ? 'ON' : 'OFF'}.`);
                                        await load();
                                      },
                                    });
                                  }}
                                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${rt.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-200 text-stone-600'}`}
                                >
                                  {rt.isActive ? 'ON' : 'OFF'}
                                </button>
                              </>
                            )}
                            <button onClick={() => addPhysicalRoom(String(p.id), rt.id, rt.name)} className="font-medium text-brass-dark hover:underline">+ Door</button>
                          </div>
                        </div>
                        {rt.rooms && rt.rooms.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {rt.rooms.map((rm) => (
                              <button
                                key={rm.id}
                                disabled={Boolean(rm.isAdminLocked)}
                                onClick={() => {
                                  const nextActive = !rm.isActive;
                                  setConfirmReq({
                                    title: `${nextActive ? 'Enable' : 'Disable'} Room Door ${rm.roomNumber}`,
                                    description: nextActive
                                      ? `Return Room ${rm.roomNumber} to active bookable inventory?`
                                      : `Hide Room ${rm.roomNumber} from new guest bookings?`,
                                    confirmLabel: nextActive ? 'Confirm Turn ON' : 'Confirm Turn OFF',
                                    variant: nextActive ? 'primary' : 'warning',
                                    onConfirm: async () => {
                                      await api.patch(`/properties/${p.id}/rooms/${rm.id}`, { isActive: nextActive });
                                      setMsg(`Room ${rm.roomNumber} turned ${nextActive ? 'ON' : 'OFF'}.`);
                                      await load();
                                    },
                                  });
                                }}
                                className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                                  rm.isAdminLocked
                                    ? 'border-rose-300 bg-rose-100 text-rose-800'
                                    : rm.isActive
                                      ? 'border-emerald-300 bg-white text-emerald-800'
                                      : 'border-stone-300 bg-stone-100 text-stone-500'
                                }`}
                              >
                                {rm.roomNumber}: {rm.isAdminLocked ? 'LOCKED' : rm.isActive ? 'ON' : 'OFF'}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-serif text-2xl font-medium text-forest">Settlement History</h2>
          <button onClick={submitBankAccount} className="btn-outline py-1.5 text-xs">Add Payout Bank Account</button>
        </div>
        {settlements.length === 0 ? (
          <EmptyState title="No settlements generated yet" description="Completed third-party bookings are bundled into periodic payout statements." />
        ) : (
          <div className="space-y-3">
            {settlements.map((s) => (
              <div key={String(s.id)} className="card-surface flex flex-wrap items-center justify-between gap-4 p-4">
                <div>
                  <p className="font-mono text-xs text-stone-500">{String(s.settlementReference)}</p>
                  <p className="text-sm text-stone-700">
                    Gross {formatMoney(s.grossAmount as string)} · Commission {formatMoney(s.commissionAmount as string)}
                  </p>
                </div>
                <div className="flex items-center gap-4">
                  <span className="font-semibold text-forest">Net {formatMoney(s.netPayable as string)}</span>
                  <StatusBadge status={String(s.status)} />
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
