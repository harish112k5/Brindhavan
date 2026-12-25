import { useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { api, extractErrorMessage } from '../services/api';
import { EmptyState, ErrorBanner, LoadingState, StatusBadge } from '../components/ui';
import { ConfirmActionModal, type ConfirmRequest } from '../components/ConfirmActionModal';

interface StaffRow {
  id: string;
  title?: string | null;
  isActive: boolean;
  canCheckInOut: boolean;
  canUpdateHousekeep: boolean;
  canViewFinancials: boolean;
  property: { id: string; name: string };
  user: { id: string; fullName: string; email: string; phone?: string | null; isActive: boolean };
}

export function OwnerStaffPage() {
  const [maxStaff, setMaxStaff] = useState(2);
  const [activeCount, setActiveCount] = useState(0);
  const [items, setItems] = useState<StaffRow[]>([]);
  const [properties, setProperties] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  const load = () =>
    Promise.all([
      api.get('/owners/staff').then((r) => {
        setMaxStaff(Number(r.data.data.maxStaff ?? 2));
        setActiveCount(Number(r.data.data.activeCount ?? 0));
        setItems(r.data.data.items ?? []);
      }),
      api.get('/owners/properties').then((r) => setProperties(r.data.data ?? [])),
    ])
      .catch((e) => setError(extractErrorMessage(e)))
      .finally(() => setLoading(false));

  useEffect(() => {
    void load();
  }, []);

  const openAddStaff = () => {
    if (properties.length === 0) {
      setError('Add a property first before assigning staff members.');
      return;
    }
    setConfirmReq({
      title: `Create Staff Member (${activeCount + 1} / ${maxStaff})`,
      description: 'Staff members can sign in with Email or Phone to handle check-ins, check-outs, housekeeping, and direct walk-in bookings at the assigned property.',
      confirmLabel: 'Confirm Create Staff Login',
      fields: [
        {
          key: 'propertyId',
          label: 'Assign to Property',
          type: 'select',
          options: properties.map((p) => ({ value: p.id, label: p.name })),
          required: true,
        },
        { key: 'fullName', label: 'Staff Full Name', type: 'text', required: true },
        { key: 'email', label: 'Staff Email', type: 'text', required: true },
        { key: 'phone', label: 'Staff Mobile Number', type: 'text', placeholder: '+91...', required: true },
        { key: 'title', label: 'Role Title', type: 'text', defaultValue: 'Front Desk Staff', required: true },
        { key: 'password', label: 'Temporary Password (8+ chars, A-Z, a-z, 0-9)', type: 'text', placeholder: 'e.g. Staff@1234', required: true },
      ],
      onConfirm: async (vals) => {
        await api.post('/owners/staff', {
          propertyId: vals.propertyId,
          fullName: vals.fullName.trim(),
          email: vals.email.trim(),
          phone: vals.phone.trim(),
          title: vals.title.trim(),
          password: vals.password,
        });
        setMsg(`Staff login created for ${vals.fullName.trim()} (${vals.email.trim()}).`);
        await load();
      },
    });
  };

  const toggleActive = (s: StaffRow) => {
    const nextActive = !s.isActive;
    setConfirmReq({
      title: `${nextActive ? 'Activate' : 'Deactivate'} Staff: ${s.user.fullName}`,
      description: nextActive
        ? `Re-enable login access for ${s.user.fullName}?`
        : `Immediately disable login access for ${s.user.fullName} and free up a staff slot?`,
      confirmLabel: nextActive ? 'Confirm Activate' : 'Confirm Deactivate',
      variant: nextActive ? 'primary' : 'warning',
      onConfirm: async () => {
        await api.patch(`/owners/staff/${s.id}`, { isActive: nextActive });
        setMsg(`Staff account ${s.user.fullName} ${nextActive ? 'activated' : 'deactivated'}.`);
        await load();
      },
    });
  };

  const resetPassword = (s: StaffRow) => {
    setConfirmReq({
      title: `Reset Password: ${s.user.fullName}`,
      description: 'Sets a new password and revokes existing active sessions for this staff member.',
      confirmLabel: 'Confirm Reset Password',
      variant: 'warning',
      fields: [{ key: 'newPassword', label: 'New Password (8+ chars, A-Z, a-z, 0-9)', type: 'text', required: true }],
      onConfirm: async (vals) => {
        await api.patch(`/owners/staff/${s.id}`, { newPassword: vals.newPassword });
        setMsg(`Password updated for ${s.user.fullName}.`);
      },
    });
  };

  if (loading) return <LoadingState label="Loading staff members..." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-forest">Property Staff Members</h1>
          <p className="mt-1 text-sm text-stone-600">
            Create up to <strong>{maxStaff}</strong> staff logins for front-desk check-in/out and direct walk-in allocation.{' '}
            <span className="font-semibold text-forest">({activeCount} / {maxStaff} active used)</span>
          </p>
        </div>
        <button
          onClick={openAddStaff}
          disabled={activeCount >= maxStaff}
          className="btn-primary gap-1.5 py-2 text-xs disabled:opacity-50"
        >
          <UserPlus className="h-4 w-4" /> {activeCount >= maxStaff ? `Limit Reached (${activeCount}/${maxStaff})` : 'Add Staff Member'}
        </button>
      </div>

      {error && <ErrorBanner message={error} />}
      {msg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{msg}</div>}

      {items.length === 0 ? (
        <EmptyState
          title="No staff members yet"
          description={`You can add 1 or 2 staff accounts to manage check-ins, room readiness, and walk-in bookings at your properties.`}
        />
      ) : (
        <div className="space-y-3">
          {items.map((s) => (
            <div key={s.id} className="card-surface flex flex-wrap items-center justify-between gap-4 p-4">
              <div>
                <p className="font-medium text-forest">{s.user.fullName} · <span className="text-xs text-stone-500">{s.title || 'Staff'}</span></p>
                <p className="text-xs text-stone-600">{s.user.email}{s.user.phone ? ` · ${s.user.phone}` : ''}</p>
                <p className="mt-0.5 text-[11px] text-stone-500">Assigned to: <strong>{s.property.name}</strong></p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={s.isActive ? 'ACTIVE' : 'SUSPENDED'} />
                <button onClick={() => resetPassword(s)} className="btn-outline py-1 text-xs">Reset Password</button>
                <button onClick={() => toggleActive(s)} className="btn-outline py-1 text-xs">
                  {s.isActive ? 'Deactivate' : 'Activate'}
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
