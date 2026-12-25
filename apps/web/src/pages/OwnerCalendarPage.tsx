import { useEffect, useState } from 'react';
import { api, extractErrorMessage } from '../services/api';
import { EmptyState, ErrorBanner, LoadingState, StatusBadge } from '../components/ui';
import { ConfirmActionModal, type ConfirmRequest } from '../components/ConfirmActionModal';

export function OwnerCalendarPage() {
  const [properties, setProperties] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedProp, setSelectedProp] = useState('');
  const [data, setData] = useState<{
    rooms: Array<{ id: string; roomNumber: string; operationalStatus: string; roomType: { name: string } }>;
    blocks: Array<{ id: string; scope: string; startDate: string; endDate: string; reason: string }>;
    reservations: Array<{ id: string; roomId: string; stayDate: string; status: string }>;
  } | null>(null);
  const [blockForm, setBlockForm] = useState({ scope: 'ROOM', roomId: '', startDate: '', endDate: '', reason: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  useEffect(() => {
    api
      .get('/owners/properties')
      .then((r) => {
        const list = r.data.data ?? [];
        setProperties(list);
        if (list[0]) setSelectedProp(list[0].id);
      })
      .finally(() => setLoading(false));
  }, []);

  const loadFeed = (propId: string) => {
    if (!propId) return;
    api.get(`/owners/properties/${propId}/availability`).then((r) => {
      setData(r.data.data);
      if (r.data.data.rooms[0]) setBlockForm((f) => ({ ...f, roomId: r.data.data.rooms[0].id }));
    });
  };

  useEffect(() => {
    loadFeed(selectedProp);
  }, [selectedProp]);

  const createBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      await api.post(`/properties/${selectedProp}/blocks`, {
        ...blockForm,
        roomId: blockForm.scope === 'ROOM' ? blockForm.roomId : undefined,
      });
      setMsg('Availability block added cleanly (verified against active bookings).');
      loadFeed(selectedProp);
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  if (loading) return <LoadingState />;
  if (properties.length === 0) return <EmptyState title="No properties found" description="Create a property first to manage its room calendar and blocks." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-serif text-3xl font-semibold text-forest">Availability &amp; Blocks Calendar</h1>
        <select value={selectedProp} onChange={(e) => setSelectedProp(e.target.value)} className="input-field w-64">
          {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      {error && <ErrorBanner message={error} />}
      {msg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{msg}</div>}

      <form onSubmit={createBlock} className="card-surface grid gap-3 p-5 sm:grid-cols-5">
        <select value={blockForm.scope} onChange={(e) => setBlockForm({ ...blockForm, scope: e.target.value })} className="input-field">
          <option value="ROOM">Single Room</option>
          <option value="PROPERTY">Entire Property</option>
        </select>
        {blockForm.scope === 'ROOM' && (
          <select value={blockForm.roomId} onChange={(e) => setBlockForm({ ...blockForm, roomId: e.target.value })} className="input-field">
            {data?.rooms.map((r) => <option key={r.id} value={r.id}>Room {r.roomNumber}</option>)}
          </select>
        )}
        <input type="date" value={blockForm.startDate} onChange={(e) => setBlockForm({ ...blockForm, startDate: e.target.value })} className="input-field" required />
        <input type="date" value={blockForm.endDate} onChange={(e) => setBlockForm({ ...blockForm, endDate: e.target.value })} className="input-field" required />
        <input value={blockForm.reason} onChange={(e) => setBlockForm({ ...blockForm, reason: e.target.value })} placeholder="Reason (maintenance/owner)" className="input-field" required />
        <button type="submit" className="btn-primary sm:col-span-5">Block Dates</button>
      </form>

      <section className="space-y-2.5">
        <h2 className="font-serif text-xl font-medium text-forest">Active Blocks</h2>
        {data?.blocks.length === 0 ? (
          <p className="text-sm text-stone-500">No active blocks on this property.</p>
        ) : (
          data?.blocks.map((b) => (
            <div key={b.id} className="card-surface flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
              <div>
                <span className="font-semibold text-forest">{b.scope}</span> · {b.startDate.slice(0, 10)} → {b.endDate.slice(0, 10)} · {b.reason}
              </div>
              <button
                onClick={() =>
                  setConfirmReq({
                    title: 'Remove Availability Block',
                    description: `Remove ${b.scope} block (${b.startDate.slice(0, 10)} → ${b.endDate.slice(0, 10)})? Dates will reopen for bookings.`,
                    confirmLabel: 'Confirm Remove Block',
                    variant: 'danger',
                    onConfirm: async () => {
                      await api.delete(`/owners/availability-blocks/${b.id}`);
                      setMsg('Availability block removed.');
                      loadFeed(selectedProp);
                    },
                  })
                }
                className="btn-outline py-1 text-xs text-rose-700"
              >
                Remove Block
              </button>
            </div>
          ))
        )}
      </section>

      <section className="space-y-2.5">
        <h2 className="font-serif text-xl font-medium text-forest">Physical Rooms &amp; Reserved Nights ({data?.reservations.length ?? 0})</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data?.rooms.map((r) => {
            const count = data.reservations.filter((res) => res.roomId === r.id).length;
            return (
              <div key={r.id} className="card-surface p-4">
                <div className="flex items-center justify-between">
                  <span className="font-serif text-lg font-medium text-forest">Room {r.roomNumber}</span>
                  <StatusBadge status={r.operationalStatus} />
                </div>
                <p className="mt-1 text-xs text-stone-500">{r.roomType.name} · {count} locked night(s)</p>
              </div>
            );
          })}
        </div>
      </section>
      <ConfirmActionModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}
