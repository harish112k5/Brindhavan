import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, extractErrorMessage } from '../services/api';
import { ErrorBanner, formatMoney, LoadingState, StatusBadge } from '../components/ui';
import { AssignMembershipModal, type AssignTargetUser } from '../components/AssignMembershipModal';
import { ConfirmActionModal, type ConfirmRequest } from '../components/ConfirmActionModal';

export function AdminOverview() {
  const [kpi, setKpi] = useState<Record<string, Record<string, number>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get('/admin/dashboard')
      .then((r) => setKpi(r.data.data))
      .catch((e) => setError(extractErrorMessage(e)))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingState label="Loading platform metrics..." />;
  if (error) return <ErrorBanner message={error} />;

  const cards = [
    { label: 'Total Users', value: kpi?.users.total ?? 0 },
    { label: 'Active Members', value: kpi?.users.activeMembers ?? 0 },
    { label: 'Brindhavan-Owned Props', value: kpi?.properties.brindhavanOwned ?? 0 },
    { label: 'Third-Party Props', value: kpi?.properties.thirdParty ?? 0 },
    { label: 'Pending Owner Approvals', value: kpi?.owners.pendingApprovals ?? 0 },
    { label: 'Pending Property Approvals', value: kpi?.properties.pendingApprovals ?? 0 },
    { label: 'Membership Revenue', value: formatMoney(kpi?.finance.membershipRevenue ?? 0) },
    { label: 'Commission Revenue', value: formatMoney(kpi?.finance.commissionRevenue ?? 0) },
    { label: 'Booking Gross Revenue', value: formatMoney(kpi?.finance.bookingGrossRevenue ?? 0) },
    { label: 'Owner Payables', value: formatMoney(kpi?.finance.ownerPayables ?? 0) },
    { label: 'Refunds', value: formatMoney(kpi?.finance.refunds ?? 0) },
    { label: 'Pending Special / Events', value: (kpi?.bookings.pendingSpecialRequests ?? 0) + (kpi?.bookings.pendingEvents ?? 0) },
  ];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-serif text-3xl font-semibold text-forest">Admin Control Center</h1>
        <p className="mt-1 text-sm text-stone-600">Centralized governance across memberships, dual-supply properties, commissions, settlements, and audit logs.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => (
          <div key={c.label} className="card-surface p-5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">{c.label}</p>
            <p className="mt-2 font-serif text-2xl font-semibold text-forest">{c.value}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AdminOwnersPage() {
  const [owners, setOwners] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [assignTarget, setAssignTarget] = useState<AssignTargetUser | null>(null);
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  const load = () => api.get('/admin/owners').then((r) => setOwners(r.data.data ?? [])).catch((e) => setError(extractErrorMessage(e))).finally(() => setLoading(false));
  useEffect(() => { void load(); }, []);

  const decide = (owner: Record<string, unknown>, status: 'APPROVED' | 'REJECTED') => {
    const id = String(owner.id);
    const label = String(owner.businessName || (owner.user as { fullName: string }).fullName);
    setConfirmReq({
      title: status === 'APPROVED' ? `Approve Owner: ${label}` : `Reject Owner: ${label}`,
      description:
        status === 'APPROVED'
          ? 'This third-party owner will be able to submit properties for Admin approval.'
          : 'This owner will be notified of the rejection reason and cannot list properties.',
      confirmLabel: status === 'APPROVED' ? 'Confirm Approval' : 'Confirm Rejection',
      variant: status === 'APPROVED' ? 'primary' : 'danger',
      fields: status === 'REJECTED' ? [{ key: 'reason', label: 'Rejection Reason', type: 'textarea', required: true, placeholder: 'Explain why KYC was rejected...' }] : undefined,
      onConfirm: async (vals) => {
        await api.post(`/admin/owners/${id}/verify`, { status, reason: vals.reason || undefined });
        setMsg(`Owner "${label}" updated to ${status}.`);
        await load();
      },
    });
  };

  const openCreateOwner = () => {
    setConfirmReq({
      title: 'Create Property Owner Credentials',
      description: 'Only Admin can create Property Owner accounts. Share the issued email/phone and temporary password securely with the owner.',
      confirmLabel: 'Confirm Create Owner',
      fields: [
        { key: 'fullName', label: 'Owner Full Name', type: 'text', required: true },
        { key: 'email', label: 'Email Address', type: 'text', required: true },
        { key: 'phone', label: 'Mobile Number', type: 'text', placeholder: '+91...', required: true },
        { key: 'password', label: 'Temporary Password (8+ chars, A-Z, a-z, 0-9)', type: 'text', placeholder: 'Owner@1234', required: true },
        {
          key: 'ownerType',
          label: 'Owner Type',
          type: 'select',
          options: [
            { value: 'INDIVIDUAL', label: 'Individual' },
            { value: 'COMPANY', label: 'Company' },
            { value: 'TRUST', label: 'Trust / Society' },
          ],
          required: true,
        },
        { key: 'businessName', label: 'Business / Estate Name (optional)', type: 'text' },
        { key: 'address', label: 'Address', type: 'textarea', required: true },
      ],
      onConfirm: async (vals) => {
        await api.post('/admin/owners/create', {
          fullName: vals.fullName.trim(),
          email: vals.email.trim(),
          phone: vals.phone.trim(),
          password: vals.password,
          ownerType: vals.ownerType,
          businessName: vals.businessName?.trim() || undefined,
          address: vals.address.trim(),
          approveImmediately: true,
        });
        setMsg(`Created Owner account for ${vals.fullName.trim()} (${vals.email.trim()} / ${vals.phone.trim()}).`);
        await load();
      },
    });
  };

  if (loading) return <LoadingState />;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-serif text-3xl font-semibold text-forest">Owner Verification &amp; Credentials</h1>
        <button onClick={openCreateOwner} className="btn-primary py-2 text-xs">+ Create Owner Credentials</button>
      </div>
      {error && <ErrorBanner message={error} />}
      {msg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{msg}</div>}
      <div className="space-y-3">
        {owners.map((o) => {
          const u = o.user as { id?: string; fullName: string; email: string; phone?: string | null; memberships?: Array<{ membershipNumber: string }> };
          const activeMem = u.memberships?.[0]?.membershipNumber;
          return (
            <div key={String(o.id)} className="card-surface flex flex-wrap items-center justify-between gap-4 p-5">
              <div>
                <h3 className="font-serif text-lg font-medium text-forest">{String(o.businessName || u.fullName)}</h3>
                <p className="text-xs text-stone-600">{u.email}{u.phone ? ` · ${u.phone}` : ''} · {String(o.ownerType)} · {String(o.address)}</p>
                {activeMem && <p className="mt-1 font-mono text-[11px] font-semibold text-emerald-800">Member ID: {activeMem}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={String(o.status)} />
                {u.id && (
                  <button
                    onClick={() =>
                      setAssignTarget({
                        userId: u.id!,
                        fullName: u.fullName,
                        email: u.email,
                        roleLabel: 'Property Owner',
                      })
                    }
                    className="btn-outline py-1.5 text-xs"
                  >
                    {activeMem ? 'Change Membership' : 'Grant Membership'}
                  </button>
                )}
                <button onClick={() => decide(o, 'APPROVED')} className="btn-primary py-1.5 text-xs">Approve</button>
                <button onClick={() => decide(o, 'REJECTED')} className="btn-outline py-1.5 text-xs text-rose-700">Reject</button>
              </div>
            </div>
          );
        })}
      </div>

      {assignTarget && (
        <AssignMembershipModal
          target={assignTarget}
          onClose={() => setAssignTarget(null)}
          onAssigned={(membershipNumber, planName) => {
            setMsg(`Granted ${planName} (${membershipNumber}) to Owner ${assignTarget.fullName}.`);
            setAssignTarget(null);
            void load();
          }}
        />
      )}
      <ConfirmActionModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}

export function AdminPropertiesPage() {
  const [props, setProps] = useState<Array<Record<string, unknown>>>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  const load = () => api.get('/admin/properties').then((r) => setProps(r.data.data ?? [])).catch((e) => setError(extractErrorMessage(e))).finally(() => setLoading(false));
  useEffect(() => { void load(); }, []);

  const setStatus = (id: string, name: string, status: string) => {
    setConfirmReq({
      title: `Set Property Status: ${status}`,
      description: `Change "${name}" status to ${status}? Published properties become bookable by members when visible and unlocked.`,
      confirmLabel: `Confirm ${status}`,
      variant: status === 'PUBLISHED' ? 'primary' : 'warning',
      onConfirm: async () => {
        setError('');
        await api.post(`/admin/properties/${id}/approve`, { status });
        setMsg(`Property "${name}" status changed to ${status}.`);
        await load();
      },
    });
  };

  const toggleVisibility = (id: string, name: string, nextVisible: boolean) => {
    setConfirmReq({
      title: `${nextVisible ? 'Show' : 'Hide'} Property: ${name}`,
      description: nextVisible
        ? `Turn "${name}" visibility ON? Guests can view and book it if published and unlocked.`
        : `Turn "${name}" visibility OFF? It will be hidden from all public search and booking pages immediately.`,
      confirmLabel: nextVisible ? 'Confirm Turn ON' : 'Confirm Turn OFF',
      variant: nextVisible ? 'primary' : 'warning',
      onConfirm: async () => {
        setError('');
        await api.patch(`/admin/properties/${id}/visibility`, { isOwnerVisible: nextVisible });
        setMsg(`Property "${name}" visibility turned ${nextVisible ? 'ON' : 'OFF'}.`);
        await load();
      },
    });
  };

  const togglePropertyLock = (id: string, name: string, lock: boolean) => {
    setConfirmReq({
      title: `${lock ? 'Lock' : 'Unlock'} Property: ${name}`,
      description: lock
        ? `Master-locking "${name}" immediately hides it from guests and blocks the Owner from re-enabling or editing prices.`
        : `Unlock "${name}" so the Owner can manage visibility and prices again?`,
      confirmLabel: lock ? 'Confirm Lock Property' : 'Confirm Unlock Property',
      variant: lock ? 'danger' : 'primary',
      fields: lock
        ? [{ key: 'reason', label: 'Lock Reason (shown to Owner)', type: 'textarea', defaultValue: 'Temporarily locked by Admin', required: true }]
        : undefined,
      onConfirm: async (vals) => {
        setError('');
        await api.patch(`/admin/properties/${id}/lock`, { isAdminLocked: lock, reason: vals.reason || undefined });
        setMsg(`Property "${name}" ${lock ? 'LOCKED (overrides Owner visibility)' : 'UNLOCKED'}.`);
        await load();
      },
    });
  };

  const toggleRoomTypeLock = (roomTypeId: string, rtName: string, lock: boolean) => {
    setConfirmReq({
      title: `${lock ? 'Lock' : 'Unlock'} Room Type: ${rtName}`,
      description: lock
        ? `Locking "${rtName}" hides all rooms under this type from guests and blocks Owner edits.`
        : `Unlock "${rtName}" so bookings and Owner edits resume?`,
      confirmLabel: lock ? 'Confirm Lock' : 'Confirm Unlock',
      variant: lock ? 'danger' : 'primary',
      fields: lock ? [{ key: 'reason', label: 'Lock Reason', type: 'textarea', defaultValue: 'Locked by Admin', required: true }] : undefined,
      onConfirm: async (vals) => {
        setError('');
        await api.patch(`/admin/room-types/${roomTypeId}/lock`, { isAdminLocked: lock, reason: vals.reason || undefined });
        setMsg(`Room type "${rtName}" ${lock ? 'locked' : 'unlocked'}.`);
        await load();
      },
    });
  };

  const toggleRoomLock = (roomId: string, roomNumber: string, lock: boolean) => {
    setConfirmReq({
      title: `${lock ? 'Lock' : 'Unlock'} Room ${roomNumber}`,
      description: lock
        ? `Admin-locking Room ${roomNumber} blocks both online bookings and walk-in allocation for this door.`
        : `Unlock Room ${roomNumber} so it returns to inventory?`,
      confirmLabel: lock ? 'Confirm Lock Door' : 'Confirm Unlock Door',
      variant: lock ? 'danger' : 'primary',
      fields: lock ? [{ key: 'reason', label: 'Lock Reason', type: 'textarea', defaultValue: 'Locked by Admin', required: true }] : undefined,
      onConfirm: async (vals) => {
        setError('');
        await api.patch(`/admin/rooms/${roomId}/lock`, { isAdminLocked: lock, reason: vals.reason || undefined });
        setMsg(`Room ${roomNumber} ${lock ? 'locked' : 'unlocked'}.`);
        await load();
      },
    });
  };

  if (loading) return <LoadingState />;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-forest">Property Approvals, Visibility &amp; Locks</h1>
          <p className="text-xs text-stone-600">Admin locks override Owner visibility immediately and hide locked properties or rooms from guests.</p>
        </div>
        <Link to="/admin/properties/new" className="btn-primary py-2 text-xs">+ Add Brindhavan Property</Link>
      </div>
      {error && <ErrorBanner message={error} />}
      {msg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{msg}</div>}
      <div className="space-y-3">
        {props.map((p) => {
          const isLocked = Boolean(p.isAdminLocked);
          const isVisible = Boolean(p.isOwnerVisible ?? true);
          const roomTypes = (p.roomTypes as Array<{
            id: string;
            name: string;
            basePrice: string;
            isActive: boolean;
            isAdminLocked: boolean;
            rooms: Array<{ id: string; roomNumber: string; isActive: boolean; isAdminLocked: boolean; operationalStatus: string }>;
          }>) ?? [];
          const expanded = expandedId === String(p.id);
          return (
            <div key={String(p.id)} className={`card-surface p-5 ${isLocked ? 'border-rose-300 bg-rose-50/30' : ''}`}>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-brass-dark">{String(p.ownershipType).replace(/_/g, ' ')}</span>
                  <h3 className="font-serif text-lg font-medium text-forest">{String(p.name)}</h3>
                  <p className="text-xs text-stone-600">
                    {String(p.city)}, {String(p.state)} ·{' '}
                    <strong className={isVisible && !isLocked && p.status === 'PUBLISHED' ? 'text-emerald-700' : 'text-rose-700'}>
                      {isLocked ? 'LOCKED BY ADMIN' : isVisible && p.status === 'PUBLISHED' ? 'VISIBLE TO GUESTS' : 'HIDDEN'}
                    </strong>
                  </p>
                  {isLocked && Boolean(p.adminLockReason) && (
                    <p className="mt-1 text-xs text-rose-700">Lock reason: {String(p.adminLockReason)}</p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={String(p.status)} />
                  <button
                    onClick={() => toggleVisibility(String(p.id), String(p.name), !isVisible)}
                    className="btn-outline py-1.5 text-xs"
                  >
                    {isVisible ? 'Turn OFF' : 'Turn ON'}
                  </button>
                  <button
                    onClick={() => togglePropertyLock(String(p.id), String(p.name), !isLocked)}
                    className={isLocked ? 'btn-primary py-1.5 text-xs' : 'btn-outline border-rose-300 py-1.5 text-xs text-rose-700'}
                  >
                    {isLocked ? 'Unlock Property' : 'Lock Property'}
                  </button>
                  <button onClick={() => setStatus(String(p.id), String(p.name), 'PUBLISHED')} className="btn-primary py-1.5 text-xs">Publish</button>
                  <button onClick={() => setExpandedId(expanded ? null : String(p.id))} className="btn-outline py-1.5 text-xs">
                    {expanded ? 'Hide Rooms' : `Manage Rooms (${roomTypes.length})`}
                  </button>
                </div>
              </div>

              {expanded && (
                <div className="mt-4 space-y-3 border-t border-stone-200 pt-4">
                  {roomTypes.map((rt) => (
                    <div key={rt.id} className={`rounded-lg border p-3 ${rt.isAdminLocked ? 'border-rose-300 bg-rose-50' : 'border-stone-200 bg-linen/50'}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-forest">{rt.name} · {formatMoney(rt.basePrice)}/night</p>
                          <p className="text-[11px] text-stone-500">
                            {rt.isAdminLocked ? 'LOCKED BY ADMIN' : rt.isActive ? 'Visible' : 'Hidden by Owner'}
                          </p>
                        </div>
                        <button
                          onClick={() => toggleRoomTypeLock(rt.id, rt.name, !rt.isAdminLocked)}
                          className={rt.isAdminLocked ? 'btn-primary py-1 text-[11px]' : 'btn-outline border-rose-300 py-1 text-[11px] text-rose-700'}
                        >
                          {rt.isAdminLocked ? 'Unlock Type' : 'Lock Type'}
                        </button>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {rt.rooms.map((rm) => (
                          <button
                            key={rm.id}
                            onClick={() => toggleRoomLock(rm.id, rm.roomNumber, !rm.isAdminLocked)}
                            className={`rounded border px-2.5 py-1 text-[11px] font-medium ${
                              rm.isAdminLocked
                                ? 'border-rose-400 bg-rose-100 text-rose-800'
                                : rm.isActive
                                  ? 'border-emerald-300 bg-white text-emerald-800'
                                  : 'border-stone-300 bg-stone-100 text-stone-600'
                            }`}
                            title="Click to Admin Lock / Unlock this specific room"
                          >
                            Room {rm.roomNumber} · {rm.isAdminLocked ? 'LOCKED' : rm.isActive ? rm.operationalStatus : 'OFF'}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <ConfirmActionModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}

export function AdminCommissionPage() {
  const [rules, setRules] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const load = () => api.get('/admin/commission-rules').then((r) => setRules(r.data.data ?? [])).finally(() => setLoading(false));
  useEffect(() => { void load(); }, []);

  if (loading) return <LoadingState />;
  return (
    <div className="space-y-5">
      <h1 className="font-serif text-3xl font-semibold text-forest">Configurable Commission Rules</h1>
      <div className="space-y-3">
        {rules.map((r) => (
          <div key={String(r.id)} className="card-surface flex flex-wrap items-center justify-between gap-4 p-5">
            <div>
              <h3 className="font-serif text-lg font-medium text-forest">{String(r.name)}</h3>
              <p className="text-xs text-stone-600">
                Basis: {String(r.basis)} · Gateway fee bearer: {String(r.gatewayFeeBearer)}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-serif text-2xl font-semibold text-forest">
                {String(r.commissionType) === 'PERCENTAGE' ? `${String(r.rateValue)}%` : formatMoney(r.rateValue as string)}
              </span>
              {Boolean(r.isSampleData) && <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-800">Sample</span>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AdminAuditLogsPage() {
  const [logs, setLogs] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => { api.get('/admin/audit-logs').then((r) => setLogs(r.data.data ?? [])).finally(() => setLoading(false)); }, []);
  if (loading) return <LoadingState />;
  return (
    <div className="space-y-5">
      <h1 className="font-serif text-3xl font-semibold text-forest">Immutable Audit Logs</h1>
      <div className="card-surface overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-stone-200 bg-linen text-xs uppercase text-stone-600">
            <tr>
              <th className="px-4 py-3">Timestamp</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3">Entity</th>
              <th className="px-4 py-3">Actor</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {logs.map((l) => (
              <tr key={String(l.id)}>
                <td className="px-4 py-2.5 text-xs text-stone-500">{new Date(String(l.createdAt)).toLocaleString()}</td>
                <td className="px-4 py-2.5 font-mono text-xs text-forest">{String(l.action)}</td>
                <td className="px-4 py-2.5 text-xs">{String(l.entityType)}</td>
                <td className="px-4 py-2.5 text-xs text-stone-600">{String((l.actor as { email?: string } | null)?.email ?? 'system')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
